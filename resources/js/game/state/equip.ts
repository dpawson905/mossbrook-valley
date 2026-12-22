import { toolLock } from '../world/opening';
import type { FieldGear } from '../api/types';
import { playSound } from '../audio/director';
import { SHORTCUTS, shortcut } from '../world/shortcuts';
import { getState, setState } from './store';
import { selectTool, toast, togglePanel } from './actions';
import { goFishing } from './angling';
import { cancelErrand } from './errand';

export function equipGear(gear: FieldGear) {
    const { snapshot, busy } = getState();
    if (!snapshot || busy) return;
    if (!snapshot.workshop?.recipes.some((p) => p.id === gear && p.owned)) {
        toast('info', 'Craft the ' + SHORTCUTS[gear].toLowerCase() + ' at a workbench.');
        return;
    }
    cancelErrand();
    setState({
        gear,
        tool: gear === 'sickle' ? 'gather' : 'water',
        panel: null,
        build: null,
        preview: null,
        selection: null,
        angling: null,
        plantTarget: null,
    });
    playSound('pluck');
}

export function useShortcut(code: string) {
    const s = getState();
    const item = code === 'KeyI' ? 'bag' : shortcut(code, s.settings.slots);
    if (!s.snapshot || s.room || !item || s.busy || (s.panel && ['account', 'settings', 'visit'].includes(s.panel)))
        return false;
    const reason = toolLock(s.snapshot.opening, item);
    if (reason) {
        toast('info', reason);
        return true;
    }
    if (item === 'sickle' || item === 'wide_can') equipGear(item);
    else if (item === 'fish') goFishing();
    else if (item === 'water' || item === 'gather' || (item === 'plant' && s.planting !== null && s.tool !== 'plant')) {
        cancelErrand();
        setState({
            gear: null,
            tool: item,
            build: null,
            preview: null,
            panel: null,
            selection: null,
            angling: null,
            plantTarget: null,
        });
        playSound('pluck');
    } else if (item === 'bag' && s.panel === 'bag') togglePanel('bag');
    else selectTool(item);
    return true;
}
