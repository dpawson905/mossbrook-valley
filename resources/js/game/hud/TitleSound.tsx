import { updateSettings } from '../state/actions';
import { useGame } from '../state/store';
import { SpeakerGlyph } from './icons';

export function TitleSound({ inline }: { inline?: boolean }) {
    const muted = useGame((s) => s.settings.muted);
    const title = muted ? 'Turn sound on' : 'Mute sound';
    return (
        <button
            aria-label={title}
            title={title}
            type="button"
            className={`${inline ? '' : 'title-sound'} pressable parchment grid size-12 place-items-center rounded-full`}
            onClick={() => updateSettings({ muted: !muted })}
        >
            <SpeakerGlyph muted={muted} className="size-7" />
        </button>
    );
}
