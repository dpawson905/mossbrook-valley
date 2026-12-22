import { ArrowLeft, ArrowRight, Camera, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';

const photos = [
    {
        image: 'falls',
        place: 'Mossveil Falls',
        alt: 'An explorer watches a waterfall tumble into a turquoise pool below the pines.',
        story: 'Follow the creek uphill or pick a quiet view and listen to the water.',
    },
    {
        image: 'ferry',
        place: 'Ferry Landing',
        alt: 'A traveler steps off a wooden pier onto a sandy cove with a chest waiting on the beach.',
        story: 'Arrive by ferry and pitch your tent somewhere you love.',
    },
    {
        image: 'camp',
        place: 'Willow Meadow',
        alt: 'A canvas tent and a wooden chest in a clearing in the valley.',
        story: 'Choose a spot, pitch your tent and make a workbench from fallen timber.',
    },
    {
        image: 'bridge',
        place: 'Market bridge',
        alt: 'A farmer crosses an arched wooden bridge near a striped market cart.',
        story: 'Meet Rowan by the bridge. Trade your catch or save up for seeds and tools.',
    },
    {
        image: 'pond',
        place: 'Lilymere',
        alt: 'Fish slip between water lilies in a pond cradled by green ridges.',
        story: 'Look between the lily pads. You might spot a golden koi.',
    },
    {
        image: 'garden',
        place: 'Kitchen garden',
        alt: 'A gardener in overalls stands beside a raised bed of lavender, lettuce and young seedlings.',
        story: 'Plant a row of seeds. Rain helps them grow while you’re away.',
    },
    {
        image: 'shore',
        place: 'South beach',
        alt: 'At sunset, a sea bass swims up to a fishing float beside a rock in the shallows.',
        story: 'Watch the shallows for fish. Approach quietly for a better chance of a bite.',
    },
];
const count = photos.length;

export function IslandAlbum({ busy, sound }: { busy: boolean; sound?: ReactNode }) {
    const album = useRef<HTMLDialogElement>(null);
    const swipe = useRef<{ x: number; y: number } | null>(null);
    const [index, setIndex] = useState(0);
    const [opened, setOpened] = useState(false);
    const photo = photos[index];
    const turn = (step: number) => setIndex((old) => (old + step + count) % count);
    const circle = 'parchment pressable grid size-12 place-items-center rounded-full';
    return (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                disabled={busy}
                className="preview-album group"
                aria-label="Island photos"
                title="See photos from the game"
                onClick={() => {
                    setOpened(true);
                    album.current?.showModal();
                }}
            >
                {['camp', 'bridge', 'falls'].map((name) => (
                    <img
                        key={name}
                        src={'/art/island/' + name + '-small.webp'}
                        width={240}
                        height={135}
                        draggable={false}
                        alt=""
                        fetchPriority="low"
                    />
                ))}
                <span className="parchment flex items-center justify-center gap-2 rounded-full px-4 font-display font-semibold">
                    <Camera size={21} />
                    <span>Island photos</span>
                </span>
            </button>
            <dialog
                ref={album}
                className="island-photo-dialog"
                role="dialog"
                aria-label="Island photos"
                data-gallery
                onClose={() => {
                    setOpened(false);
                    swipe.current = null;
                }}
                onClick={(ev) => {
                    if (ev.target === ev.currentTarget) album.current?.close();
                }}
                onKeyDown={(ev) => {
                    if (ev.altKey || ev.metaKey || ev.ctrlKey) return;
                    if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
                        ev.preventDefault();
                        turn(ev.key === 'ArrowRight' ? 1 : -1);
                    }
                }}
            >
                <div className="island-photo-stage">
                    <div className="island-photo-head">
                        {sound ?? <div aria-hidden className="size-12" />}
                        <span className="font-display text-xl font-semibold text-parchment-light">Island photos</span>
                        <button
                            type="button"
                            className={circle}
                            aria-label="Back"
                            title="Back to menu"
                            onClick={() => album.current?.close()}
                        >
                            <X />
                        </button>
                    </div>
                    <figure
                        className="island-print"
                        onTouchStart={(ev) => {
                            const point = ev.touches[0];
                            swipe.current = ev.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
                        }}
                        onTouchCancel={() => {
                            swipe.current = null;
                        }}
                        onTouchEnd={(ev) => {
                            const start = swipe.current;
                            swipe.current = null;
                            if (!start || ev.touches.length) return;
                            const dx = ev.changedTouches[0].clientX - start.x;
                            const dy = ev.changedTouches[0].clientY - start.y;
                            if (Math.abs(dx) > Math.max(35, 1.5 * Math.abs(dy))) turn(dx < 0 ? 1 : -1);
                        }}
                    >
                        {opened && (
                            <img
                                className="island-photo"
                                src={'/art/island/' + photo.image + '.webp'}
                                width="1440"
                                height="810"
                                draggable="false"
                                alt={photo.alt}
                            />
                        )}
                        <figcaption className="island-caption" aria-live="polite" aria-atomic="true">
                            <strong className="font-display">{photo.place}</strong>
                            <span>{photo.story}</span>
                        </figcaption>
                    </figure>
                    <div className="island-photo-nav">
                        <button
                            type="button"
                            className={circle}
                            aria-label="Previous photo"
                            title="Previous photo"
                            data-step="-1"
                            onClick={() => turn(-1)}
                        >
                            <ArrowLeft />
                        </button>
                        <span className="min-w-16 text-center font-display text-lg font-semibold tabular-nums text-parchment-light">
                            {index + 1} / {count}
                        </span>
                        <button
                            type="button"
                            className={circle}
                            aria-label="Next photo"
                            title="Next photo"
                            data-step="1"
                            data-default
                            onClick={() => turn(1)}
                        >
                            <ArrowRight />
                        </button>
                    </div>
                </div>
            </dialog>
        </>
    );
}
