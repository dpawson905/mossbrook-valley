import { useEffect, useState } from 'react';
import {
    BookOpen,
    ChevronRight,
    Globe2,
    Heart,
    House,
    KeyRound,
    Lock,
    Mail,
    PackageOpen,
    Send,
    Users,
    Hand,
    HandHeart,
} from 'lucide-react';
import type { Gesture, Snapshot, World } from '../../api/types';
import { api } from '../../api/client';
import { togglePanel, write, toast, closePanel } from '../../state/actions';
import { enterVisit, endVisit } from '../../state/travel';
import { emote } from '../../state/company';
import { islandInvitation, clearPassage } from '../../state/invitation';
import { useGame, type PanelId } from '../../state/store';
import { isFounder, visitCode } from '../../world/community';
import { AtlasIcon, PeopleGlyph } from '../icons';
import { Panel, Section } from '../Panel';
import { Tabs } from '../Tabs';
import { shareLink, CopyLink, Postcards, unread } from './Correspondence';

const modes = [
    { id: 'private', name: 'Private', icon: Lock, detail: 'Only you and your residents live here.' },
    { id: 'code', name: 'By code', icon: KeyRound, detail: 'Anyone with your visit link or code can drop by.' },
    { id: 'public', name: 'Public', icon: Globe2, detail: 'Players can find your island in the public directory.' },
] as const;

function Privacy({ snapshot }: { snapshot: Snapshot }) {
    const { privacy } = snapshot.world;
    const code = snapshot.social?.invite_code;
    const [next, choose] = useState<World['privacy'] | 'rotate' | null>(null);
    const busy = useGame((s) => s.busy);
    const changed = next && next !== 'rotate' ? next : privacy;
    return (
        <>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Visitor access">
                {modes.map(({ id, name, icon: Icon }) => (
                    <button
                        disabled={busy}
                        className={'valley-action ' + (changed === id ? 'gold-button' : '')}
                        key={id}
                        aria-pressed={changed === id}
                        onClick={() => choose(id === privacy ? null : id)}
                    >
                        <Icon size={15} />
                        {name}
                    </button>
                ))}
            </div>
            <p className="my-2 text-sm font-semibold text-cocoa-soft">{modes.find((m) => m.id === changed)?.detail}</p>
            {next ? (
                <div className="inset-card rounded-2xl p-3">
                    <p>
                        {next === 'rotate'
                            ? 'Replace your visit code? The old link will stop working.'
                            : 'Change visitor access?'}{' '}
                        Current visits will end. Residents keep their homes.
                    </p>
                    <div className="mt-2 flex gap-2">
                        <button className="valley-action" onClick={() => choose(null)}>
                            Cancel
                        </button>
                        <button
                            className="valley-action gold-button"
                            disabled={busy}
                            onClick={async () => {
                                const result = await write(() =>
                                    next === 'rotate' ? api.rotateCode() : api.privacy(next),
                                );
                                if (result.ok) {
                                    choose(null);
                                    toast(
                                        'success',
                                        next === 'rotate' ? 'New visit code ready.' : 'Visitor access saved.',
                                    );
                                } else toast('error', result.message);
                            }}
                        >
                            {next === 'rotate' ? 'Replace code' : 'Save access'}
                        </button>
                    </div>
                </div>
            ) : (
                privacy === 'code' &&
                code && (
                    <>
                        <code className="inset-card block select-all break-all rounded-xl p-2 text-sm font-bold">
                            {code}
                        </code>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            <CopyLink value={shareLink('visit', code)} label="Copy link" />
                            <CopyLink value={code} label="Copy code" />
                            <button className="quiet-action" onClick={() => choose('rotate')}>
                                Replace code
                            </button>
                        </div>
                    </>
                )
            )}
        </>
    );
}

function ByCode() {
    const [code, setCode] = useState(() => {
        const invite = islandInvitation();
        return invite?.type === 'visit' ? invite.token : '';
    });
    const [error, report] = useState('');
    const busy = useGame((s) => s.busy);
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const parsed = visitCode(code);
                if (!parsed) {
                    report('Paste the full visit code or visit link.');
                    return;
                }
                const result = await enterVisit({ code: parsed });
                if (!result.ok) report(result.message);
            }}
        >
            <label className="mb-1 block font-display text-base" htmlFor="visit-code">
                Visit by code
            </label>
            <div className="flex gap-1.5">
                <input
                    className="valley-input min-w-0"
                    id="visit-code"
                    autoComplete="off"
                    spellCheck={false}
                    value={code}
                    placeholder="Paste a visit link or code"
                    onChange={(e) => {
                        report('');
                        setCode(e.target.value);
                    }}
                />
                <button className="valley-action gold-button" disabled={!code.trim() || busy} type="submit">
                    <Send size={16} />
                    Visit
                </button>
            </div>
            {error && (
                <p role="alert" className="mt-1 text-sm text-[#984429]">
                    {error}
                </p>
            )}
        </form>
    );
}

export function Company() {
    const peers = useGame((s) => s.company);
    const connection = useGame((s) => s.connection);
    return (
        <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold leading-snug text-cocoa-soft" role="status">
            <span
                className={
                    'size-2 shrink-0 rounded-full ' + (connection === 'online' ? 'bg-[#639138]' : 'bg-[#d57b30]')
                }
            />
            {connection === 'online'
                ? peers.length
                    ? 'Here with ' + peers.map((p) => p.display_name).join(', ')
                    : 'Just you on the island right now'
                : connection === 'retry'
                  ? 'Reconnecting · Live updates paused'
                  : 'Connecting to the island…'}
        </p>
    );
}
const greetings = [
    ['wave', 'Wave', Hand],
    ['heart', 'Heart', Heart],
    ['clap', 'Clap', HandHeart],
] as const;
export function Greetings() {
    const connection = useGame((s) => s.connection);
    const send = (gesture: Gesture) => {
        closePanel();
        void emote(gesture);
    };
    return (
        <div className="valley-emotes">
            {greetings.map(([id, label, Icon]) => (
                <button
                    type="button"
                    className="quiet-action"
                    key={id}
                    title={label}
                    disabled={connection !== 'online'}
                    onClick={() => send(id)}
                >
                    <Icon size={20} fill={id === 'heart' ? '#e97754' : '#ffe096'} />
                    {label}
                </button>
            ))}
        </div>
    );
}
export function GuestDock() {
    const busy = useGame((s) => s.busy);
    const connection = useGame((s) => s.connection);
    const visit = useGame((s) => s.visit);
    if (!visit) return null;
    return (
        <div className="guest-dock parchment">
            <button
                className="quiet-action"
                type="button"
                onClick={() => togglePanel('visit')}
                title="Visiting and sharing"
            >
                <span
                    className={'size-2 rounded-full ' + (connection === 'online' ? 'bg-[#69943c]' : 'bg-[#d57b30]')}
                />
                <span className="max-w-32 truncate">{visit.landscape.world.name}</span>
            </button>
            <Greetings />
            <button className="quiet-action" type="button" onClick={() => togglePanel('mailbox')}>
                <Mail size={18} />
                Note
            </button>
            <button className="valley-action gold-button" disabled={busy} type="button" onClick={() => void endVisit()}>
                <House size={18} />
                Home
            </button>
        </div>
    );
}
export function QuickGestures() {
    return (
        <Panel title="Say hello" anchor="corner" glyph={<Hand size={24} />}>
            <Greetings />
            <Company />
        </Panel>
    );
}
export function ShareRow({
    panel,
    label,
    icon: Icon,
    alert = false,
}: {
    panel: PanelId;
    label: string;
    icon: typeof Mail;
    alert?: boolean;
}) {
    return (
        <button className="valley-row pressable" onClick={() => togglePanel(panel)}>
            <Icon size={19} />
            <span className="flex-1">{label}</span>
            {alert && <span className="rounded-full bg-[#a54e29] px-2 py-0.5 text-xs text-white">New</span>}
            <ChevronRight size={15} />
        </button>
    );
}
const sections = [
    { id: 'directory', label: 'Visit' },
    { id: 'island', label: 'My island' },
] as const;
export function VisitPanel({ snapshot }: { snapshot: Snapshot }) {
    const { world, player } = snapshot;
    const visit = useGame((s) => s.visit);
    const busy = useGame((s) => s.busy);
    const seen = useGame((s) => s.mailSeen);
    const mail = useGame((s) => s.mailId);
    const [section, go] = useState<'directory' | 'island'>('directory');
    useEffect(() => {
        if (islandInvitation()?.type === 'visit') clearPassage();
    }, []);
    const demo = !!player.demo_expires_at;
    if (demo)
        return (
            <Panel title="Visit" anchor="corner" glyph={<PeopleGlyph className="size-8" />}>
                <div className="flex items-center gap-3">
                    <AtlasIcon art="tide:map" className="size-16 shrink-0" />
                    <p>This 30-minute demo is a solo island. Sign in to visit friends and invite people to stay.</p>
                </div>
                <button
                    type="button"
                    className="valley-action gold-button mt-3 w-full"
                    onClick={() => togglePanel('account')}
                >
                    Open account
                </button>
            </Panel>
        );
    const host = isFounder(snapshot);
    return (
        <Panel title={visit ? 'Visiting' : 'Island visits'} anchor="corner" glyph={<PeopleGlyph className="size-8" />}>
            {!visit && <Tabs label="Island travel" tabs={sections} active={section} onChange={go} />}
            {visit ? (
                <div className="space-y-2">
                    <p className="font-display text-xl leading-tight">{world.name}</p>
                    <p className="text-sm font-semibold">
                        Hosted by {visit.landscape.host.display_name}. Walk up to a growing plant to water it, or pet an
                        animal. Gifts from the donation bin come home with you.
                    </p>
                    <Greetings />
                    <ShareRow panel="mailbox" label="Send a note" icon={Mail} />
                    {snapshot.bin && <ShareRow panel="donations" label="Donation bin" icon={PackageOpen} />}
                    <button
                        className="valley-action gold-button w-full"
                        disabled={busy}
                        onClick={() => void endVisit()}
                    >
                        <House size={18} />
                        Return home
                    </button>
                    <Company />
                </div>
            ) : section === 'directory' ? (
                <>
                    <ByCode />
                    <Section title="Public directory">
                        <Postcards />
                    </Section>
                    {!player.is_guest && <ShareRow panel="moveIn" label="Use a move-in invitation" icon={KeyRound} />}
                </>
            ) : (
                <>
                    <p className="font-display text-xl font-semibold leading-tight">{world.name}</p>
                    <Company />
                    <Greetings />
                    <div className="my-2 grid gap-1.5">
                        {snapshot.community && (
                            <ShareRow
                                panel="neighbors"
                                label={'Residents · ' + snapshot.community.members.length + ' / 6'}
                                icon={Users}
                            />
                        )}
                        {host && snapshot.social?.inbox && (
                            <ShareRow
                                panel="mailbox"
                                label="Mailbox guestbook"
                                icon={BookOpen}
                                alert={unread(snapshot, seen, mail)}
                            />
                        )}
                        {snapshot.bin && <ShareRow panel="donations" label="Donation bin" icon={PackageOpen} />}
                    </div>
                    {host ? (
                        <Section title="Visitor access">
                            <Privacy snapshot={snapshot} />
                        </Section>
                    ) : (
                        <p className="text-sm font-semibold text-cocoa-soft">
                            The island founder manages visitor access.
                        </p>
                    )}
                </>
            )}
        </Panel>
    );
}
