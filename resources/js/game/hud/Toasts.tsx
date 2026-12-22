import { dismissToast } from '../state/actions';
import { useGame, type Toast, type ToastTone } from '../state/store';

import { AtlasIcon, type Art } from './icons';

export const MOMENT: Record<NonNullable<Toast['celebration']>['icon'], Art> = {
    workbench: 'workshop:workbench',
    harvest: 'field:vegetable_basket',
    sale: 'tools:coin',
    goal: 'neighbors:star_medal',
    level: 'neighbors:star_medal',
    plan: 'creek:blueprint',
    find: 'tide:tide_chest',
};

const TONE_DOT: Record<ToastTone, string> = {
    success: 'bg-leaf',
    error: 'bg-berry',
    info: 'bg-gold-deep',
};

/** Brief, gentle confirmations and server messages. Announced politely to screen readers. */
export function Toasts() {
    const toasts = useGame((state) => state.toasts);
    return (
        <div aria-live="polite" className="flex flex-col items-center gap-1.5">
            {toasts.map((toast) => (
                <button
                    key={toast.id}
                    type="button"
                    data-panel-trigger=""
                    onClick={() => dismissToast(toast.id)}
                    title="Dismiss"
                    className={
                        toast.celebration
                            ? 'parchment animate-rise pointer-events-auto flex items-center gap-2 rounded-[1.35rem] py-1.5 pr-4 pl-2.5 text-left leading-tight'
                            : 'parchment-sm animate-rise pointer-events-auto flex max-w-[min(92vw,26rem)] items-center gap-2 rounded-full py-1.5 pr-4 pl-3 text-left text-[0.92rem] leading-tight'
                    }
                >
                    {toast.celebration ? (
                        <>
                            <AtlasIcon art={MOMENT[toast.celebration.icon]} className="size-11 shrink-0" />
                            <span>
                                <strong className="block font-display text-[1.04rem] font-semibold leading-tight">
                                    {toast.celebration.title}
                                </strong>
                                <span className="block text-[.82rem] font-semibold leading-tight text-cocoa-soft">
                                    {toast.text}
                                </span>
                            </span>
                        </>
                    ) : (
                        <>
                            <span
                                aria-hidden="true"
                                className={`size-2.5 flex-none rounded-full ${TONE_DOT[toast.tone]}`}
                            />
                            <span role={toast.tone === 'error' ? 'alert' : undefined}>{toast.text}</span>
                        </>
                    )}
                </button>
            ))}
        </div>
    );
}
