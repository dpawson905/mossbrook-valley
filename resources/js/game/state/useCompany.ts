import { useEffect } from 'react';
import { useGame } from './store';
import { islandInvitation } from './invitation';
import { getState, setState } from './store';

export function useCompany(reverbKey?: string | null) {
    const snapshot = useGame((s) => s.snapshot);
    const { room, channel, inbox } = snapshot?.social ?? {};
    const me = snapshot?.player.id;
    const trial = snapshot?.player.demo_expires_at;
    const screen = useGame((s) => s.screen);
    const busy = useGame((s) => s.busy);
    useEffect(() => {
        if (!me || trial || screen || busy || getState().visit) return;
        const offer = () => {
            const link = islandInvitation();
            if (link) setState({ panel: link.type === 'visit' ? 'visit' : 'moveIn' });
        };
        offer();
        window.addEventListener('hashchange', offer);
        return () => window.removeEventListener('hashchange', offer);
    }, [me, trial, screen, busy]);
    useEffect(() => {
        if (!me || !room || !channel || trial || screen) return;
        let mounted = true,
            stop: (() => void) | null = null;
        void import('./reverb')
            .then(({ joinChannel }) => {
                if (mounted)
                    stop = joinChannel(
                        me,
                        {
                            room,
                            channel,
                            inbox: inbox ?? null,
                            invite_code: null,
                            latest_note_id: null,
                        },
                        reverbKey,
                    );
            })
            .catch(() => {
                if (mounted) setState({ connection: 'retry' });
            });
        return () => {
            mounted = false;
            stop?.();
        };
    }, [me, room, channel, inbox, trial, screen, reverbKey]);
}
