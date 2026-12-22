import { useEffect, useState } from 'react';
import { ArrowLeft, Box, Footprints, KeyRound, PackageCheck, Sailboat, Users } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { CampChart } from '../CampChart';
import { plotAt, surveyed } from '../../world/camps';
import type { AccountLink, Household, MovePreview, Snapshot } from '../../api/types';
import {
    announceAccount,
    closePanel,
    refreshHome,
    sessionReplaced,
    toast,
    togglePanel,
    unpack,
    walkToPlace,
    write,
} from '../../state/actions';
import { clearPassage, islandInvitation } from '../../state/invitation';
import { setState, useGame } from '../../state/store';
import { isFounder, moveToken, packedLabel } from '../../world/community';
import { Panel, Section } from '../Panel';
import { AtlasIcon } from '../icons';
import { useServerNow } from '../useServerNow';
import { CopyLink, shareLink } from './Correspondence';

function explain(error: unknown) {
    if (error instanceof ApiError && error.kind === 'replaced') sessionReplaced();
    return error instanceof ApiError ? error.detail : 'Couldn’t reach the harbor. Try again in a moment.';
}
function until(seconds: number) {
    return new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
function InviteHousehold({ members }: { members: string }) {
    const [links, show] = useState<AccountLink[] | null>(null);
    const [fresh, issue] = useState<Awaited<ReturnType<typeof api.inviteResident>> | null>(null);
    const [error, fail] = useState('');
    const [busy, wait] = useState(false);
    const [refresh, bump] = useState(0);
    const now = useServerNow(10000);
    useEffect(() => {
        let alive = true;
        void api
            .residentInvitations()
            .then((data) => {
                if (alive) {
                    show(data.invitations);
                    issue((current) =>
                        current &&
                        data.invitations.some((link) => link.id === current.id && (link.revoked_at || link.used_at))
                            ? null
                            : current,
                    );
                }
            })
            .catch((error) => {
                if (alive) fail(explain(error));
            });
        return () => {
            alive = false;
        };
    }, [refresh, members]);
    const active = links?.filter((i) => i.expires_at > now && !i.used_at && !i.revoked_at) ?? [];
    async function update(id?: number) {
        if (busy) return;
        wait(true);
        fail('');
        try {
            if (id) {
                await api.revokeResident(id);
                if (id === fresh?.id) issue(null);
                toast('success', 'Move-in link cancelled.');
            } else issue(await api.inviteResident());
            bump((x) => x + 1);
        } catch (error) {
            fail(explain(error));
        } finally {
            wait(false);
        }
    }
    return (
        <Section title="Invite a resident">
            <p className="text-sm font-semibold leading-snug text-cocoa-soft">
                Invite someone who already has an account. Each link works once for seven days. They can move in while
                you’re away.
            </p>
            {fresh && fresh.expires_at > now ? (
                <div className="inset-card mt-2 grid gap-2 rounded-2xl p-2">
                    <p className="text-sm font-bold">Copy this link before closing.</p>
                    <input
                        className="valley-input"
                        aria-label="New move-in link"
                        data-hold-update
                        readOnly
                        onFocus={(e) => e.target.select()}
                        value={shareLink('move-in', fresh.token)}
                    />
                    <CopyLink value={shareLink('move-in', fresh.token)} label="Copy move-in link" />
                    <button className="quiet-action" onClick={() => issue(null)}>
                        Done copying
                    </button>
                </div>
            ) : (
                <button className="valley-action gold-button my-2 w-full" onClick={() => void update()} disabled={busy}>
                    <KeyRound size={17} />
                    Create move-in link
                </button>
            )}
            {error && <p role="alert">{error}</p>}
            {active.map((link) => (
                <div className="mt-1.5 flex items-center justify-between gap-1.5" key={link.id}>
                    <span className="text-sm font-semibold">
                        Link {link.id} · Until {until(link.expires_at)}
                    </span>
                    <button
                        className="quiet-action"
                        disabled={busy}
                        aria-label={'Revoke link ' + link.id}
                        onClick={() => void update(link.id)}
                    >
                        Revoke
                    </button>
                </div>
            ))}
        </Section>
    );
}

export function Households({ snapshot }: { snapshot: Snapshot }) {
    const me = snapshot.player.id;
    const busy = useGame((s) => s.busy);
    const [target, pick] = useState<Household | null>(null);
    const host = isFounder(snapshot);
    const residents = snapshot.community;
    const room = snapshot.social?.room;
    if (!residents || !room) return null;
    const departing = target?.player.id === me;
    async function leave() {
        if (!target || !room || busy) return;
        const result = await write(() => api.packUp(room, target.player.id), { switchIsland: departing });
        if (!result.ok) {
            toast('error', result.message);
            void refreshHome();
            return;
        }
        if (departing) announceAccount();
        closePanel();
        toast(
            'success',
            departing
                ? 'Your belongings are safe on ' + snapshot.world.name + ' until you return.'
                : target.player.display_name + '’s things are safely packed.',
        );
    }
    return (
        <Panel anchor="corner" title="Residents" glyph={<Users size={24} />}>
            {target ? (
                <div className="grid gap-3">
                    <p className="font-display text-xl">
                        {departing
                            ? 'Move out of ' + snapshot.world.name + '?'
                            : 'Pack up ' + target.player.display_name + '’s home?'}
                    </p>
                    <p>
                        {departing ? 'Your' : 'Their'} spot opens up. Buildings, animals, plants and belongings stay
                        safe on this island until {departing ? 'you' : 'they'} return with a new invitation. Donations
                        stay in the bin.
                    </p>
                    <p className="text-sm font-semibold text-cocoa-soft">
                        Current visits will end and outstanding move-in links will be cancelled.
                    </p>
                    <div className="flex gap-2">
                        <button className="valley-action flex-1" disabled={busy} onClick={() => pick(null)}>
                            Cancel
                        </button>
                        <button
                            className="valley-action gold-button flex-1"
                            disabled={busy}
                            onClick={() => void leave()}
                        >
                            {departing ? 'Move out' : 'Pack up home'}
                        </button>
                    </div>
                </div>
            ) : (
                <>
                    <p className="mb-2 font-semibold">
                        {snapshot.world.name} · {residents.members.length} of 6 homes
                    </p>
                    <p className="mb-2 text-sm font-semibold text-cocoa-soft">
                        Build in open areas and keep a yard of your own. Everyone can help water and pet animals.
                    </p>
                    <div className="grid gap-1.5">
                        {residents.members.map((member) => {
                            const { player, entrance } = member;
                            const self = player.id === me;
                            const founder = player.id === residents.founder_id;
                            return (
                                <div
                                    key={player.id}
                                    className="inset-card flex min-w-0 flex-wrap items-center gap-1.5 rounded-2xl p-2"
                                >
                                    <AtlasIcon
                                        art={member.cabin_level ? 'build:cabin' : 'field:compass'}
                                        className="size-10"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <p className="break-words font-display text-lg font-medium leading-tight">
                                            {player.display_name}
                                        </p>
                                        <p className="text-sm font-semibold text-cocoa-soft">
                                            {founder ? 'Founder' : 'Resident'}
                                            {self ? ' · You' : ''}
                                        </p>
                                    </div>
                                    <button
                                        className="quiet-action"
                                        title="Walk to home"
                                        aria-label={'Walk to ' + player.display_name + '’s home'}
                                        onClick={() =>
                                            walkToPlace({ ...entrance, name: player.display_name + '’s home' })
                                        }
                                    >
                                        <Footprints size={16} />
                                        Walk
                                    </button>
                                    {!founder && (self || host) && (
                                        <button className="quiet-action" disabled={busy} onClick={() => pick(member)}>
                                            {self ? 'Move out' : 'Pack up'}
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    {!!snapshot.packed?.length && (
                        <button className="valley-row mt-2" onClick={() => togglePanel('packing')}>
                            <Box size={19} />
                            Unpack belongings · {snapshot.packed.length}
                        </button>
                    )}
                    {host &&
                        (snapshot.player.is_guest ? (
                            <p className="mt-2">Save your farm to an account before inviting residents.</p>
                        ) : snapshot.opening && !snapshot.opening.site ? (
                            <p className="mt-2">Pitch a tent first to invite residents.</p>
                        ) : residents.members.length === 6 ? (
                            <p className="mt-2">All six homes are taken.</p>
                        ) : (
                            <InviteHousehold members={residents.members.map((m) => m.player.id).join(',')} />
                        ))}
                    <button className="quiet-action mt-3" onClick={() => togglePanel('visit')}>
                        <ArrowLeft size={16} />
                        Island visits
                    </button>
                </>
            )}
        </Panel>
    );
}

export function Unpacking({ snapshot }: { snapshot: Snapshot }) {
    return (
        <Panel anchor="corner" title="Packed belongings" glyph={<PackageCheck size={24} />}>
            <p className="mb-2">These spots changed while you were away. Pick a new home for each item.</p>
            {snapshot.packed?.map((item) => (
                <button key={item.type + item.id} className="valley-row mb-1.5" onClick={() => unpack(item)}>
                    <Box size={18} />
                    <span className="flex-1">{packedLabel(item)}</span>Unpack
                </button>
            ))}
        </Panel>
    );
}
export function MovingIn({ snapshot }: { snapshot: Snapshot }) {
    const [text, edit] = useState(() => {
        const invitation = islandInvitation();
        return invitation?.type === 'move-in' ? invitation.token : '';
    });
    const [preview, show] = useState<MovePreview | null>(null);
    const [site, choose] = useState('');
    const spot = plotAt(site);
    const possible = preview?.survey ? spot && surveyed(preview.survey, spot) : !!site;
    const [error, fail] = useState('');
    const [checking, pending] = useState(false);
    const busy = useGame((s) => s.busy);
    useEffect(() => {
        if (islandInvitation()?.type === 'move-in' && !snapshot.player.is_guest) clearPassage();
    }, [snapshot.player.is_guest]);
    async function check() {
        const token = moveToken(text);
        if (!token) {
            fail('Paste the full move-in link from the island founder.');
            return;
        }
        fail('');
        pending(true);
        try {
            show(await api.previewIsland(token));
        } catch (e) {
            fail(explain(e));
        } finally {
            pending(false);
        }
    }
    async function join() {
        if (!preview || !site || !possible || busy) return;
        fail('');
        const result = await write(() => api.moveIn(moveToken(text), site), { switchIsland: true });
        if (!result.ok) {
            fail(result.message);
            show(null);
            choose('');
            return;
        }
        clearPassage();
        announceAccount();
        setState({ screen: 'ferry', panel: null });
    }
    return (
        <Panel title="Move in" anchor="corner" glyph={<Sailboat size={25} />}>
            {snapshot.player.is_guest ? (
                <>
                    <p>Log in or save your homestead to accept this invitation.</p>
                    <button className="valley-action gold-button mt-3" onClick={() => togglePanel('account')}>
                        Open account
                    </button>
                </>
            ) : preview ? (
                <div className="grid gap-2">
                    <p className="font-display text-xl leading-snug">
                        {preview.returning ? 'Return to ' : 'Settle on '}
                        {preview.name}
                    </p>
                    <p className="text-sm font-semibold">
                        Live with {preview.founder.display_name}.{' '}
                        {preview.returning ? 'Your belongings are waiting here.' : 'Bring your own tent and tools.'} All
                        three of your island slots stay yours.
                    </p>
                    <p className="text-sm font-bold text-cocoa-soft">
                        Building {preview.construction_rate}× · Growing {preview.crop_rate}× · Animals{' '}
                        {preview.animal_rate}×
                    </p>
                    <p className="font-display font-medium">Choose your homesite</p>
                    {preview.survey && preview.landscape ? (
                        <div className="camp-invite inset-card">
                            <CampChart
                                survey={preview.survey}
                                geography={preview.landscape}
                                id={site}
                                choose={choose}
                                disabled={busy}
                            />
                            <p>
                                Keep homes {preview.survey.separation} tiles apart. Your yard covers 10 × 9 tiles. You
                                can garden and build elsewhere too.
                            </p>
                        </div>
                    ) : preview.sites.length ? (
                        preview.sites.map((s) => (
                            <button
                                key={s.id}
                                className={
                                    'pressable flex items-center gap-2 rounded-2xl p-2 text-left ' +
                                    (site === s.id ? 'gold-button' : 'inset-card')
                                }
                                aria-pressed={site === s.id}
                                onClick={() => choose(s.id)}
                            >
                                <AtlasIcon
                                    art={
                                        s.id === 'cove'
                                            ? 'tide:palm'
                                            : s.id === 'pond'
                                              ? 'creek:golden_koi'
                                              : s.id === 'heights' || s.id === 'summit'
                                                ? 'tide:hill'
                                                : 'tide:hibiscus'
                                    }
                                    className="size-11 shrink-0"
                                />
                                <span>
                                    <span className="block font-display text-lg font-medium leading-tight">
                                        {s.name}
                                    </span>
                                    <span className="block text-sm font-semibold leading-snug">{s.description}</span>
                                </span>
                            </button>
                        ))
                    ) : (
                        <p>There are no open sites right now.</p>
                    )}
                    <button
                        className="valley-action gold-button"
                        data-camp-confirm=""
                        disabled={!possible || busy}
                        onClick={() => void join()}
                    >
                        Move in
                        {preview.survey ? ' here' : site ? ' at ' + preview.sites.find((s) => s.id === site)?.name : ''}
                    </button>
                </div>
            ) : (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!checking) void check();
                    }}
                >
                    <p className="mb-2 text-sm font-semibold">
                        The founder can send you a one-use link. Living here gives you your own home, bag, coins and
                        progress.
                    </p>
                    <label className="grid gap-1 font-bold">
                        Move-in link
                        <input
                            className="valley-input min-w-0"
                            value={text}
                            onChange={(e) => edit(e.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="Paste your invitation"
                        />
                    </label>
                    <button
                        className="valley-action gold-button mt-3 w-full"
                        disabled={!text.trim() || checking}
                        type="submit"
                    >
                        See open sites
                    </button>
                </form>
            )}
            {error && (
                <p role="alert" className="mt-2">
                    {error}
                </p>
            )}
        </Panel>
    );
}
