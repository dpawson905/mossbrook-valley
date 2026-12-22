import { useEffect, useState, type ReactNode } from 'react';
import { seenKey } from '../../state/mail';
import { ArrowLeft, ArrowRight, Copy, Mail, RefreshCw } from 'lucide-react';
import type { PageData, Postcard, Snapshot } from '../../api/types';
import { api, ApiError } from '../../api/client';
import { sessionReplaced, toast, togglePanel, visitAction } from '../../state/actions';
import { setState, useGame } from '../../state/store';
import { enterVisit } from '../../state/travel';
import { isFounder } from '../../world/community';
import { Panel } from '../Panel';
import { AtlasIcon } from '../icons';

export function shareLink(type: 'visit' | 'move-in', code: string) {
    return location.origin + '/#' + type + '=' + code;
}
export function CopyLink({ value, label }: { value: string; label: string }) {
    const [failed, fail] = useState(false);
    return (
        <>
            <button
                type="button"
                className="valley-action"
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(value);
                        toast('success', 'Copied. Share it with a friend.');
                    } catch {
                        fail(true);
                    }
                }}
            >
                <Copy size={16} />
                {label}
            </button>
            {failed && (
                <input
                    aria-label={label + ' manually'}
                    readOnly
                    value={value}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                    className="valley-input"
                />
            )}
        </>
    );
}

function Pages<T extends PageData>({
    load,
    version,
    children,
}: {
    load: (page: number) => Promise<T>;
    version?: number | null;
    children: (data: T) => ReactNode;
}) {
    const [page, setPage] = useState(1);
    const [tick, retry] = useState(0);
    const [data, show] = useState<T | null>(null);
    const [error, report] = useState('');
    useEffect(() => {
        let current = true;
        report('');
        void load(page)
            .then((result) => {
                if (current) show(result);
            })
            .catch((e) => {
                if (!current) return;
                if (e instanceof ApiError && e.kind === 'replaced') sessionReplaced();
                report(e instanceof ApiError ? e.detail : 'Please try again in a moment.');
            });
        return () => {
            current = false;
        };
    }, [page, version, tick, load]);
    return (
        <>
            {error ? (
                <p role="alert">{error}</p>
            ) : data && data.page === page ? (
                children(data)
            ) : (
                <p role="status" className="p-3 text-center">
                    Checking for postcards…
                </p>
            )}
            <div className="mt-2 flex items-center justify-center gap-2">
                {page > 1 && (
                    <button className="valley-action" onClick={() => setPage(page - 1)}>
                        <ArrowLeft size={16} />
                        Previous
                    </button>
                )}
                <button className="quiet-action" title="Check again" onClick={() => retry((t) => t + 1)}>
                    <RefreshCw size={15} />
                    Refresh
                </button>
                {data?.has_more && (
                    <button className="valley-action" onClick={() => setPage(page + 1)}>
                        Next
                        <ArrowRight size={16} />
                    </button>
                )}
            </div>
        </>
    );
}

export function CardArt({ index }: { index: number }) {
    return (
        <div
            aria-hidden="true"
            className="postcard-view"
            style={{
                backgroundPosition:
                    (index % 2 ? '99.5%' : '0.5%') + ' ' + [0.25, 50, 99.75][Math.floor(index / 2)] + '%',
            }}
        />
    );
}
function Card({ farm, busy }: { farm: Postcard; busy: boolean }) {
    const image = farm.animals ? 2 : farm.crops > 3 ? 4 : farm.trees > 0 ? 3 : farm.cabin_level ? 0 : 5;
    return (
        <button
            className="valley-postcard pressable"
            type="button"
            aria-label={'Visit ' + farm.name + ' with ' + farm.owner.display_name}
            disabled={busy}
            onClick={async () => {
                const result = await enterVisit({ room: farm.room });
                if (!result.ok) toast('error', result.message);
            }}
        >
            <CardArt index={image} />
            <div className="min-w-0 flex-1 py-1 text-left">
                <p className="truncate font-display text-lg font-semibold leading-tight">{farm.name}</p>
                <p className="truncate text-sm">{farm.owner.display_name}</p>
                <p className="text-xs font-semibold text-cocoa-soft">
                    {farm.animals} {farm.animals === 1 ? 'animal' : 'animals'} · {farm.crops + farm.trees}{' '}
                    {farm.crops + farm.trees === 1 ? 'plant' : 'plants'}
                </p>
            </div>
            <span className="gold-button grid size-8 shrink-0 place-items-center rounded-full" aria-hidden="true">
                <ArrowRight size={17} />
            </span>
        </button>
    );
}
export function Postcards() {
    const busy = useGame((s) => s.busy);
    return (
        <Pages load={api.directory}>
            {(data) =>
                data.farms.length ? (
                    <div className="postcard-grid">
                        {data.farms.map((farm) => (
                            <Card key={farm.room} farm={farm} busy={busy} />
                        ))}
                    </div>
                ) : (
                    <div className="inset-card flex items-center gap-3 rounded-2xl p-3">
                        <CardArt index={1} />
                        <div className="min-w-0">
                            <p className="font-display text-lg leading-tight">Quiet on the water</p>
                            <p className="text-sm">
                                Open islands will appear here. You can still visit with a friend’s code.
                            </p>
                        </div>
                    </div>
                )
            }
        </Pages>
    );
}

export function unread(snapshot: Snapshot, seen: number, latest: number | null) {
    return !!snapshot.social?.inbox && Math.max(latest ?? 0, snapshot.social.latest_note_id ?? 0) > seen;
}
function ReadNotes({ snapshot }: { snapshot: Snapshot }) {
    const mailId = useGame((s) => s.mailId);
    return (
        <Pages load={api.guestbook} version={mailId ?? snapshot.social?.latest_note_id}>
            {(data) => <Letters snapshot={snapshot} data={data} />}
        </Pages>
    );
}

function Letters({ data, snapshot }: { snapshot: Snapshot; data: Awaited<ReturnType<typeof api.guestbook>> }) {
    const newest = data.page === 1 ? data.entries[0]?.id : null;
    useEffect(() => {
        if (!newest) return;
        setState((s) => ({ mailSeen: Math.max(newest, s.mailSeen) }));
        try {
            window.localStorage.setItem(seenKey(snapshot), String(newest));
        } catch {
            /* The current play session still remembers it. */
        }
    }, [newest, snapshot]);
    if (data.entries.length === 0)
        return (
            <div className="inset-card flex items-center gap-3 rounded-2xl p-3">
                <AtlasIcon art="neighbors:letter" className="size-14 shrink-0" />
                <p>Still waiting for the first letter. Visitors can leave a note at the mailbox.</p>
            </div>
        );
    return (
        <div className="grid gap-2">
            {data.entries.map((note) => (
                <article key={note.id} className="valley-letter">
                    <p className="flex flex-wrap items-center justify-between gap-1">
                        <strong className="font-display text-lg">{note.author.display_name}</strong>
                        <time className="text-xs text-cocoa-soft">
                            {new Date(note.created_at * 1000).toLocaleString(undefined, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                            })}
                        </time>
                    </p>
                    <p className="break-words">{note.message}</p>
                </article>
            ))}
        </div>
    );
}

function WriteNote() {
    const busy = useGame((s) => s.busy);
    const [note, setNote] = useState('');
    const [error, report] = useState('');
    const host = useGame((s) => s.visit?.landscape.host.display_name);
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault();
                if (!note.trim() || busy) return;
                const result = await visitAction((room) => api.sendNote(room, note.trim()));
                if (result.ok) togglePanel('mailbox');
                else report(result.message);
            }}
        >
            <label className="mb-1 block text-sm font-bold" htmlFor="guest-note">
                Leave a note for {host}. Only they can read it.
            </label>
            <textarea
                id="guest-note"
                className="valley-input min-h-24 resize-y"
                value={note}
                maxLength={200}
                placeholder="That little garden by the river made my day."
                onChange={(e) => {
                    report('');
                    setNote(e.target.value.replace(/[\r\n\t]/g, ' '));
                }}
            />
            <div className="mt-1 flex items-center justify-between">
                <span className="text-sm font-semibold text-cocoa-soft">{note.length} / 200</span>
                <button type="submit" className="valley-action gold-button" disabled={!note.trim() || busy}>
                    <Mail size={18} />
                    Send note
                </button>
            </div>
            {error && <p role="alert">{error}</p>}
        </form>
    );
}

export function Mailbox({ snapshot }: { snapshot: Snapshot }) {
    const away = useGame((s) => !!s.visit);
    return (
        <Panel title={away ? 'Send a note' : 'Guestbook'} anchor="corner" art="neighbors:letter">
            {away ? (
                <WriteNote />
            ) : isFounder(snapshot) && snapshot.social?.inbox ? (
                <ReadNotes snapshot={snapshot} />
            ) : (
                <p>Mail goes to the founder’s mailbox.</p>
            )}
        </Panel>
    );
}
