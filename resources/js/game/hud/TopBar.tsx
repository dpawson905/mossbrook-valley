import type { ReactNode } from 'react';
import { Undo2, X } from 'lucide-react';

import { closePanel, togglePanel, undoEdit, undoLabel, updateSettings } from '../state/actions';
import { chatBadge, chatReady, openMessages } from '../state/chat';
import { useGame, type PanelId } from '../state/store';
import { AtlasIcon, ChatGlyph, GearGlyph, PeopleGlyph, SpeakerGlyph } from './icons';
import { useServerNow } from './useServerNow';

function UndoButton() {
    const now = useServerNow();
    const label = useGame((s) => undoLabel(s, now));
    const id = useGame((s) => (s.errand ? undefined : s.snapshot?.undo?.id));
    const busy = useGame((s) => s.busy);
    const keyboard = useGame((s) => s.device === 'mouse');
    if (!label) return null;
    const keys = /Mac/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z';
    const Icon = id === undefined ? X : Undo2;
    return (
        <button
            type="button"
            disabled={busy}
            aria-label={label}
            aria-keyshortcuts="Control+Z Meta+Z"
            title={keyboard ? `${label} (${keys})` : label}
            className="undo-edit parchment-sm pressable pointer-events-auto flex items-center gap-1.5 self-center rounded-full font-display font-semibold text-cocoa disabled:opacity-60"
            onClick={(event) => {
                if (event.detail <= 1) void undoEdit(id);
            }}
        >
            <Icon aria-hidden="true" size={19} strokeWidth={2.7} />
            <span className="hidden min-[650px]:inline">{id === undefined ? 'Cancel' : 'Undo'}</span>
            {keyboard && (
                <kbd className="hidden rounded-md border border-amber-800/30 bg-white/40 px-1.5 py-0.5 font-display text-xs xl:inline">
                    {keys}
                </kbd>
            )}
        </button>
    );
}

interface RoundButtonProps {
    label: string;
    hint?: string;
    onClick: () => void;
    pressed?: boolean;
    expanded?: boolean;
    /** Drawn in gold without claiming a pressed state, for a button whose name already says what it does. */
    highlighted?: boolean;
    children: ReactNode;
}

/** A round parchment button with a hover and focus tooltip beneath it. */
function RoundButton({ label, hint, onClick, pressed, expanded, highlighted, children }: RoundButtonProps) {
    const active = pressed === true || expanded === true || highlighted === true;
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            aria-pressed={pressed}
            aria-expanded={expanded}
            data-panel-trigger=""
            className={`group pressable pointer-events-auto relative grid size-12 place-items-center rounded-full sm:size-14 ${
                active ? 'gold-button' : 'parchment'
            }`}
        >
            {children}
            <span
                role="tooltip"
                className="cocoa-glass pointer-events-none absolute top-full right-0 mt-2 rounded-full px-3 py-1 text-sm whitespace-nowrap text-parchment-light opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            >
                {hint ?? label}
            </span>
        </button>
    );
}

/** The map, neighbors and device controls stay available on the trail. */
export function TopBar() {
    const company = useGame((s) => s.company.length);
    const mail = useGame(
        (s) =>
            !!s.snapshot?.social?.inbox &&
            Math.max(s.mailId ?? 0, s.snapshot?.social?.latest_note_id ?? 0) > s.mailSeen,
    );
    const panel = useGame((state) => state.panel);
    const glen = useGame((s) => !!s.glen);
    const inside = useGame((s) => !!s.room);
    const muted = useGame((state) => state.settings.muted);
    const chat = useGame(chatReady);
    const waiting = useGame((s) => chatBadge(s.chat));
    const hasUndo = useGame((s) => !!s.snapshot?.undo || (!!s.errand && s.tool === 'plant'));
    const toggle = (id: PanelId) => () => togglePanel(id);

    return (
        <nav aria-label="Homestead menu" className="homestead-menu flex">
            {hasUndo && <UndoButton />}
            {!inside && !glen && (
                <>
                    <RoundButton
                        label="Island map"
                        hint="Island map (M)"
                        expanded={panel === 'map'}
                        onClick={toggle('map')}
                    >
                        <AtlasIcon art="tide:map" className="size-[65%]" />
                    </RoundButton>
                    <RoundButton
                        label="Visit"
                        hint="Visiting and sharing"
                        highlighted={mail || company > 0}
                        onClick={toggle('visit')}
                        expanded={panel === 'visit'}
                    >
                        <PeopleGlyph className="size-7 sm:size-8" />
                        {(mail || company > 0) && (
                            <span className="visit-count" aria-hidden="true">
                                {mail ? <AtlasIcon art="neighbors:letter" className="size-6" /> : company}
                            </span>
                        )}
                    </RoundButton>
                </>
            )}
            {chat && (
                <RoundButton
                    label={waiting ? `Chat, ${waiting} new` : 'Chat'}
                    hint="Chat (/)"
                    highlighted={waiting > 0}
                    expanded={panel === 'messages'}
                    onClick={() => (panel === 'messages' ? closePanel() : openMessages())}
                >
                    <ChatGlyph className="size-7 sm:size-8" />
                    {waiting > 0 && (
                        <span className="visit-count" aria-hidden="true">
                            {waiting > 9 ? '9+' : waiting}
                        </span>
                    )}
                </RoundButton>
            )}
            {/* Named for what a press does and drawn as what is true now, so neither is ever out of step. */}
            <RoundButton
                label={muted ? 'Turn sound on' : 'Mute sound'}
                hint={muted ? 'Sound is off. Turn it on' : 'Sound is on. Mute'}
                onClick={() => updateSettings({ muted: !muted })}
                highlighted={muted}
            >
                <SpeakerGlyph muted={muted} className="size-7 sm:size-8" />
            </RoundButton>
            <RoundButton
                label="Settings"
                onClick={toggle('settings')}
                expanded={panel === 'settings' || panel === 'account'}
            >
                <GearGlyph className="size-7 sm:size-8" />
            </RoundButton>
        </nav>
    );
}
