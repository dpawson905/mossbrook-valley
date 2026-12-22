import { toolLock } from '../world/opening';
import { numberFor } from '../world/shortcuts';
import { selectTool, stopTool, togglePanel } from '../state/actions';
import { useGame, type ToolId } from '../state/store';
import { AtlasIcon, type Art } from './icons';

const TOOLS: readonly { id: ToolId; label: string; art: Art; hint: string }[] = [
    { id: 'explore', label: 'Explore', art: 'tools:explore', hint: 'Explore, visit locals, fish or watch the valley' },
    { id: 'gather', label: 'Gather', art: 'tools:gather', hint: 'Harvest what is ripe and gather from the land' },
    { id: 'plant', label: 'Plant', art: 'tools:plant', hint: 'Choose a seed, then double-click a bed, soil or grass' },
    { id: 'water', label: 'Water', art: 'tools:water', hint: 'Water each planting once to bring it on sooner' },
    { id: 'build', label: 'Build', art: 'tools:build', hint: 'Build, move and upgrade' },
    { id: 'animals', label: 'Animals', art: 'tools:animals', hint: 'Your animals' },
    { id: 'bag', label: 'Bag', art: 'tools:bag', hint: 'Everything you are carrying' },
];

/** The bottom tray: seven tools, each an illustration over its name, with the active one in gold. */
export function ToolTray() {
    const opening = useGame((s) => s.snapshot?.opening);
    const visible = opening ? TOOLS.filter((t) => !toolLock(opening, t.id)) : TOOLS;
    const tool = useGame((state) => state.tool);
    const gear = useGame((s) => s.gear);
    const panel = useGame((state) => state.panel);
    const keyboard = useGame((s) => s.device === 'mouse');
    const slots = useGame((s) => s.settings.slots);

    return (
        <div
            role="toolbar"
            aria-label="Tools"
            aria-orientation="horizontal"
            className="tool-tray parchment pointer-events-auto grid"
            style={{
                gridTemplateColumns: 'repeat(' + visible.length + ',minmax(0,1fr))',
                width: 'calc(var(--tray-width) * ' + visible.length + ' / 7)',
            }}
        >
            {visible.map(({ id, label, art, hint }) => {
                const selected = tool === id;
                const active = selected ? gear : null;
                const display = active === 'sickle' ? 'Sickle' : active === 'wide_can' ? 'Wide can' : label;
                const hotkey = numberFor(slots, active ?? id);
                return (
                    <button
                        key={id}
                        type="button"
                        onClick={() =>
                            active
                                ? stopTool()
                                : id === 'explore' && selected && (!panel || panel === 'explore')
                                  ? togglePanel('explore')
                                  : selectTool(id)
                        }
                        data-tool={id}
                        aria-pressed={selected}
                        aria-expanded={panel === id}
                        aria-keyshortcuts={hotkey}
                        title={active ? 'Put away ' + display.toLowerCase() : keyboard ? hotkey + ' · ' + hint : hint}
                        data-panel-trigger=""
                        className={`pressable relative flex min-w-0 flex-col items-center justify-center ${
                            selected ? 'gold-button' : 'border-2 border-transparent hover:bg-parchment-deep/45'
                        }`}
                    >
                        {keyboard && (
                            <kbd aria-hidden="true" className="slot-number">
                                {hotkey}
                            </kbd>
                        )}
                        <AtlasIcon art={active ? `workshop:${active}` : art} className="size-10 sm:size-[3.4rem]" />
                        <span className="font-display leading-tight font-semibold">{display}</span>
                    </button>
                );
            })}
        </div>
    );
}
