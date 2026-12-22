import { Head, Link } from '@inertiajs/react';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

export default function Error({ error }: Props) {
    return (
        <>
            <Head title="Mossbrook Valley" />
            <main className="fixed inset-0 grid place-items-center bg-[linear-gradient(to_bottom,#6dbcf0_0%,#e0f4e2_70%,#d8f0e0_100%)] p-4">
                <div className="parchment flex max-w-sm flex-col items-center gap-2 rounded-[1.75rem] px-7 py-6 text-center">
                    <p className="font-display text-[2.6rem] leading-none font-semibold">{error.status}</p>
                    <p className="text-[1rem] font-semibold text-cocoa-soft">{error.message}</p>
                    <Link
                        href="/"
                        className="gold-button pressable font-display mt-2 rounded-full px-5 py-1.5 text-[1.02rem] font-semibold"
                    >
                        Back to the homestead
                    </Link>
                </div>
            </main>
        </>
    );
}
