import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';

import { invitation, islandInvitation } from './game/state/invitation';

// Remove one-use registration fragments before the router records its initial URL.
invitation();
islandInvitation();
void createInertiaApp({
    serverHead: true,
    progress: {
        color: '#f7c64a',
    },
});

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
