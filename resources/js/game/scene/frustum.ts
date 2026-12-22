import { Frustum, Matrix4, Sphere, type Camera } from 'three';
const transformed = new Matrix4();
const bounds = new Sphere();
/** Outdoor patches share the view after the walking camera has finished its follow step. */
export const outdoorView = new Frustum();

/** Test individual bodies within a batch, keeping anything still crossing the screen edge. */
export function inOutdoorView(x: number, y: number, z: number, radius: number) {
    bounds.center.set(x, y, z);
    bounds.radius = radius;
    return outdoorView.intersectsSphere(bounds);
}

export function updateOutdoorView(camera: Camera) {
    camera.updateMatrixWorld();
    outdoorView.setFromProjectionMatrix(
        transformed.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
}
