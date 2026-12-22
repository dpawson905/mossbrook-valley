import type { Emblem } from '../world/places';

/** Simple shapes which stay distinct even on the small map. */
export function MapEmblem({ kind }: { kind: Emblem }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="block size-full"
            strokeLinecap="round"
            strokeLinejoin="round"
            stroke="#653e27"
            strokeWidth="1.55"
        >
            {kind === 'landing' ? (
                <>
                    <path d="M12 15V3l6 2-6 2" fill="#ff7853" />
                    <path d="M5 15l2-6h10l2 6" fill="#fffae3" />
                    <path d="M8 11h2m4 0h2" stroke="#346a86" strokeWidth="2.2" />
                    <path d="M2 14h20l-4 5H6Z" fill="#2680ab" stroke="#224d6d" />
                    <path d="M3 20q2 2 4 0t5 0 5 0 4 0" stroke="#348cbc" fill="none" />
                </>
            ) : kind === 'golf' ? (
                <>
                    <ellipse cx="12" cy="18.25" rx="10" ry="3.8" fill="#76c866" stroke="#276237" />
                    <ellipse cx="10" cy="18" rx="3.8" ry="1.4" fill="#20432f" />
                    <path d="M10 18V2l11 4-11 4" fill="#ec5848" strokeWidth="2" />
                    <circle cx="18" cy="15" r="2.4" fill="#fffbee" />
                </>
            ) : kind === 'garden' ? (
                <>
                    <path d="M12 20V11" stroke="#275c3c" strokeWidth="2.4" />
                    <path d="M11.5 14Q2 15 2 6q10-1 9.5 8Z" fill="#91bf3b" stroke="#2b6034" />
                    <path d="M12 12Q11 2 22 3q0 10-10 9Z" fill="#3eaa54" stroke="#225733" />
                    <path d="M4 21c0-4 4-4 5-4q4-3 7 0 4 0 4 4Z" fill="#b8743e" />
                </>
            ) : kind === 'camp' ? (
                <>
                    <path d="M10 2l11 18H2L14 2" fill="#ffb338" strokeWidth="2" />
                    <path d="M12 7v12h9" fill="#db5936" stroke="none" />
                    <path d="M8 20l4-9 3 9Z" fill="#83412b" />
                </>
            ) : (
                <>
                    <path d="M16 4h3v7h-3z" fill="#985632" />
                    <path d="M4 11l8-7 8 7v10H4Z" fill="#ffdf91" />
                    <path d="M1 11 12 2l11 9-2 2-9-7-9 7Z" fill="#df5533" />
                    <path d="M10 21v-7h4v7" fill="#874925" />
                </>
            )}
        </svg>
    );
}
