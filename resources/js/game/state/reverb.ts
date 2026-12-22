import Pusher, { type Members } from 'pusher-js';
import { api, ApiError } from '../api/client';
import type { Gesture, Pose, PublicPlayer, Social } from '../api/types';
import { samplePose, poseChanged } from '../world/poses';
import { getState, setState } from './store';
import { runtime } from './runtime';
import { controlMoved, inControl } from './play';
import { refreshHome, sessionReplaced, toast } from './actions';
import { poseFromWire, roster, syncSeats, greet, reactions, sparkles } from './company';
import { requestChatSync } from './chat';

interface Member {
    id: string;
    info: Omit<PublicPlayer, 'id'>;
}
function player(m: Member): PublicPlayer {
    return { ...m.info, id: Number(m.id) };
}

export function joinChannel(me: number, social: Social, reverbKey?: string | null) {
    const key = reverbKey ?? import.meta.env.VITE_REVERB_APP_KEY;
    const secure = location.protocol === 'https:' || import.meta.env.VITE_REVERB_SCHEME === 'https';
    const port = Number(import.meta.env.VITE_REVERB_PORT) || Number(location.port) || (secure ? 443 : 80);
    const { room, inbox, channel } = social;
    if (!key) {
        setState({ connection: 'retry' });
        return () => {};
    }
    let disposed = false;
    let seatCheckUntil = 0;
    const current = () =>
        !disposed && getState().snapshot?.social?.room === room && me === getState().snapshot?.player.id;
    let refresh = 0,
        retry = 0,
        refreshing = false,
        dirty = false;
    let online = false,
        sending = false,
        sendSoon = false,
        connectedBefore = false;
    let lastCast: string | undefined;
    let previous: Pose | null = null,
        heartbeat = 0,
        silence = 0;
    function requestUpdate(wait = 210) {
        dirty = true;
        if (refresh || refreshing) return;
        refresh = window.setTimeout(async () => {
            refresh = 0;
            if (!current()) return;
            if (document.hidden) return;
            if (getState().busy) {
                requestUpdate(300);
                return;
            }
            dirty = false;
            refreshing = true;
            try {
                await refreshHome();
            } finally {
                refreshing = false;
                if (current() && dirty) requestUpdate();
            }
        }, wait);
    }
    // The notification is empty on purpose. Messages only ever arrive in the authorized sync that follows.
    const chatChanged = () => {
        if (current()) requestChatSync();
    };
    function stale(error: unknown) {
        if (!current() || !(error instanceof ApiError)) return;
        if (error.kind === 'replaced') sessionReplaced();
        else if ([401, 403, 404, 409].includes(error.status)) requestUpdate();
    }
    setState({ connection: 'joining' });
    const client = new Pusher(key, {
        cluster: 'local',
        wsHost: location.hostname,
        wsPort: port,
        wssPort: port,
        forceTLS: secure,
        enabledTransports: ['ws', 'wss'],
        enableStats: false,
        channelAuthorization: {
            customHandler: ({ socketId, channelName }, done) => {
                if (!current()) {
                    done(new Error('Left island'), null);
                    return;
                }
                void api.authorize(socketId, channelName).then(
                    (value) => {
                        if (current()) done(null, value);
                    },
                    (error) => {
                        if (!current()) return;
                        stale(error);
                        done(new Error('Island authorization failed'), null);
                    },
                );
            },
        },
    });
    function reconnect() {
        if (!current()) return;
        online = false;
        setState({ connection: 'retry' });
        roster([]);
        if (!retry)
            retry = window.setTimeout(() => {
                retry = 0;
                if (!current()) return;
                if (client.connection.state === 'connected') client.subscribe('presence-' + channel);
                else client.connect();
            }, 6000);
    }
    client.connection.bind('state_change', ({ current: status }: { current: string }) => {
        if (['failed', 'disconnected', 'unavailable'].includes(status) || (online && status !== 'connected'))
            reconnect();
    });
    if (inControl(me)) {
        const own = client.subscribe('private-farmer.' + me);
        own.bind('play.moved', (event: Parameters<typeof controlMoved>[0]) => {
            if (current()) controlMoved(event);
        });
        own.bind('chat.changed', chatChanged);
    }
    const presence = client.subscribe('presence-' + channel);
    const crowd = () => getState().company;
    presence.bind('pusher:subscription_succeeded', (members: Members) => {
        if (!current()) return;
        window.clearTimeout(retry);
        retry = 0;
        const list: PublicPlayer[] = [];
        members.each((m: Member) => list.push(player(m)));
        roster(list);
        // Let farmers who stayed on the island announce occupied seats before we reclaim one.
        if (getState().resumingRest) {
            if (crowd().length) seatCheckUntil = performance.now() + 1650;
            else setState({ resumingRest: false });
        }
        online = true;
        sendSoon = true;
        setState({ connection: 'online' });
        if (connectedBefore || crowd().length) requestUpdate(40);
        if (connectedBefore) chatChanged();
        connectedBefore = true;
    });
    presence.bind('pusher:subscription_error', reconnect);
    presence.bind('pusher:member_added', (m: Member) => {
        if (!current()) return;
        roster([...crowd().filter((other) => other.id !== Number(m.id)), player(m)]);
        sendSoon = true;
        requestChatSync(600);
    });
    presence.bind('pusher:member_removed', (m: Member) => {
        if (!current()) return;
        roster(crowd().filter((p) => p.id !== Number(m.id)));
        requestChatSync(600);
    });
    presence.bind('chat.changed', chatChanged);
    presence.bind('appearance.changed', ({ player }: { player: PublicPlayer }) => {
        if (current()) roster(crowd().map((p) => (p.id === player.id ? player : p)));
    });
    presence.bind('player.pose', (data: Parameters<typeof poseFromWire>[0]) => {
        if (current()) poseFromWire(data);
    });
    presence.bind('player.emote', ({ player_id, emote }: { player_id: number; emote: Gesture }) => {
        if (current() && me !== player_id) greet(player_id, emote);
    });
    presence.bind('world.changed', () => {
        if (current()) requestUpdate();
    });
    presence.bind('visit.revoked', () => {
        if (current()) requestUpdate(0);
    });
    for (const [event, kind] of [
        ['crop.helped', 'water'],
        ['animal.petted', 'pet'],
    ] as const) {
        presence.bind(event, (data: { player_id: number; id: number; x?: number; z?: number }) => {
            if (!current() || me === data.player_id) return;
            sparkles(data, kind);
            requestUpdate();
        });
    }
    if (inbox) {
        const letters = client.subscribe('private-' + inbox);
        letters.bind('visit.joined', ({ player }: { player: PublicPlayer }) => {
            if (!current()) return;
            toast('info', player.display_name + ' arrived at the bridge.');
            requestUpdate();
        });
        letters.bind('guestbook.arrived', ({ id }: { id: number }) => {
            if (!current()) return;
            setState({ mailId: id });
            toast('info', 'A visitor left a note in your mailbox.');
        });
        letters.bind('pusher:subscription_error', () => {
            if (current()) requestUpdate();
        });
    }
    async function position() {
        const { snapshot, room: indoors, screen, busy, glen, angling, rest: seat } = getState();
        const now = performance.now();
        if (
            !current() ||
            !online ||
            sending ||
            !snapshot ||
            document.hidden ||
            busy ||
            screen ||
            now < silence ||
            !crowd().length
        )
            return;
        if (seat && getState().resumingRest) {
            if (now < seatCheckUntil) return;
            setState({ resumingRest: false });
        }
        const p = samplePose(glen?.returnTo ?? runtime.player, snapshot.world.width, snapshot.world.depth);
        if (indoors) p.moving = false;
        const outside = !p.moving && !indoors && !glen;
        if (seat && outside) p.resting_on = seat.id;
        const line = outside && !seat && angling?.stage === 'holding' ? snapshot.fishing.cast : null;
        if (line) p.holding_line = true;
        // Only the local comparison needs the private ID. The server supplies the public float.
        const cast = line ? line.id + ':' + line.outcome : undefined;
        if (!sendSoon && now < heartbeat && cast === lastCast && !poseChanged(previous, p)) return;
        sending = true;
        sendSoon = false;
        try {
            const res = await api.pose(room, p);
            if (!current()) return;
            if (res.sent) {
                previous = p;
                lastCast = cast;
                heartbeat = now + 5300;
                if (getState().connection === 'retry') setState({ connection: 'online' });
            } else {
                silence = now + 2000;
                setState({ connection: 'retry' });
            }
        } catch (error) {
            silence = now + 2000;
            stale(error);
        } finally {
            sending = false;
        }
    }
    const timer = window.setInterval(() => {
        if (current() && getState().seated.length) syncSeats(performance.now());
        void position();
    }, 205);
    const visible = () => {
        if (!document.hidden && current()) {
            sendSoon = true;
            if (dirty || getState().visit) requestUpdate(50);
            if (!online) client.connect();
        }
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
        disposed = true;
        window.clearTimeout(retry);
        window.clearTimeout(refresh);
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange', visible);
        client.unbind_all();
        client.connection.unbind('state_change');
        presence.unbind_all();
        client.channel('private-farmer.' + me)?.unbind_all();
        if (inbox) client.channel('private-' + inbox)?.unbind_all();
        client.disconnect();
        roster([]);
        reactions.clear();
        setState({ connection: 'away' });
    };
}
