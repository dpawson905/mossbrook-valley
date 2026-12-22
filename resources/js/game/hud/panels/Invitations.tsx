import { useEffect, useRef, useState } from 'react';
import { Copy, Link2, Ticket } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import type { LinkPage } from '../../api/types';
import { formatDate, formatWhen } from '../../world/calendar';
import { useServerNow } from '../useServerNow';

const button = 'pressable parchment-sm rounded-full min-h-9 px-3 py-1 font-display font-semibold disabled:opacity-55';
function problem(error: unknown) {
    return error instanceof ApiError ? error.detail : 'Couldn’t reach the island. Try again in a moment.';
}
function Manager() {
    const [data, setData] = useState<LinkPage | null>(null);
    const [page, setPage] = useState(1);
    const [reload, setReload] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [cancel, setCancel] = useState<number | null>(null);
    const [fresh, setFresh] = useState<{ id: number; url: string } | null>(null);
    const [copied, setCopied] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const now = useServerNow(15000);
    useEffect(() => {
        let active = true;
        void api.invitations(page).then(
            (list) => {
                if (active) {
                    setData(list);
                    setError('');
                }
            },
            (e) => {
                if (active) setError(problem(e));
            },
        );
        return () => {
            active = false;
        };
    }, [page, reload]);
    async function issue() {
        setBusy(true);
        setError('');
        setCancel(null);
        try {
            const item = await api.issueLink();
            setCopied(false);
            setFresh({ id: item.id, url: location.origin + '/#register=' + item.token });
            setPage(1);
            setReload((n) => n + 1);
        } catch (e) {
            setError(problem(e));
        } finally {
            setBusy(false);
        }
    }
    async function revoke(id: number) {
        setBusy(true);
        setError('');
        try {
            await api.revokeLink(id);
            if (id === fresh?.id) setFresh(null);
            setCancel(null);
            setReload((n) => n + 1);
        } catch (e) {
            setError(problem(e));
        } finally {
            setBusy(false);
        }
    }
    async function copy() {
        if (!fresh) return;
        input.current?.select();
        try {
            await navigator.clipboard.writeText(fresh.url);
            setCopied(true);
        } catch {
            setError('Select the link above and copy it to share.');
        }
    }
    const active = fresh && data?.invitations.find((v) => v.id === fresh.id);
    return (
        <div className="mt-2 grid gap-2 text-sm font-semibold">
            <p>Each link creates one account and lasts seven days. Visiting an island uses a separate code.</p>
            {fresh && (!active || (!active.used_at && !active.revoked_at && active.expires_at > now)) ? (
                <div>
                    <p className="mb-1.5">Link #{fresh.id} appears only here. Copy it before closing.</p>
                    <input
                        ref={input}
                        data-hold-update
                        type="text"
                        readOnly
                        autoComplete="off"
                        aria-label="One-use signup link"
                        value={fresh.url}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full rounded-xl bg-white/70 px-2 py-2 text-sm select-all"
                    />
                    <div className="mt-2 flex gap-2">
                        <button
                            type="button"
                            onClick={() => void copy()}
                            className={button + ' flex items-center gap-1'}
                        >
                            <Copy size={16} />
                            {copied ? 'Copied' : 'Copy link'}
                        </button>
                        <button type="button" onClick={() => setFresh(null)} className={button}>
                            Done
                        </button>
                    </div>
                </div>
            ) : (
                <button
                    type="button"
                    className="gold-button pressable flex min-h-10 items-center justify-center gap-1.5 rounded-full px-2 font-display font-semibold"
                    disabled={busy}
                    onClick={() => void issue()}
                >
                    <Link2 size={18} />
                    Create signup link
                </button>
            )}
            {error && (
                <div role="alert" className="text-red-800">
                    {error}{' '}
                    <button type="button" className="underline" onClick={() => setReload((n) => n + 1)}>
                        Refresh
                    </button>
                </div>
            )}
            {!data && !error && <p role="status">Checking invitations…</p>}
            {data?.invitations.map((item) => {
                const status = item.used_at
                    ? 'Used'
                    : item.revoked_at
                      ? 'Revoked'
                      : item.expires_at <= now
                        ? 'Expired'
                        : null;
                return (
                    <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-1 border-t border-caramel/40 pt-1.5"
                    >
                        <p>
                            #{item.id} · {formatDate(item.created_at, now)}
                            <span className="block text-xs text-cocoa-soft">
                                {status ?? 'Expires ' + formatWhen(item.expires_at, now)}
                            </span>
                        </p>
                        {!status &&
                            (cancel === item.id ? (
                                <div className="flex gap-1">
                                    <button type="button" className={button} onClick={() => setCancel(null)}>
                                        Keep
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        className={button}
                                        onClick={() => void revoke(item.id)}
                                    >
                                        Confirm revoke
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    disabled={busy}
                                    className={button}
                                    onClick={() => setCancel(item.id)}
                                >
                                    Revoke
                                </button>
                            ))}
                    </div>
                );
            })}
            {(page > 1 || data?.has_more) && (
                <div className="flex justify-between gap-2">
                    <button
                        type="button"
                        disabled={busy || page === 1}
                        onClick={() => setPage(page - 1)}
                        className={button}
                    >
                        Newer
                    </button>
                    <button
                        type="button"
                        disabled={busy || !data?.has_more}
                        onClick={() => setPage(page + 1)}
                        className={button}
                    >
                        Older
                    </button>
                </div>
            )}
        </div>
    );
}
export function Invitations() {
    const [show, setShow] = useState(false);
    return (
        <section className="inset-card rounded-2xl px-3 py-2.5">
            <button
                type="button"
                aria-expanded={show}
                className="pressable flex min-h-9 w-full items-center gap-1.5 font-display font-semibold"
                onClick={() => setShow(!show)}
            >
                <Ticket size={19} />
                Account invitations<span className="ml-auto text-sm">{show ? 'Close' : 'Manage'}</span>
            </button>
            {show && <Manager />}
        </section>
    );
}
