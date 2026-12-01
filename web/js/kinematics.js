/**
 * Kinematics and 3D Vector Geometry for Pose Analysis in JavaScript.
 * Calculates 3D joint angles using X, Y, and Z (depth) coordinates to compensate for oblique camera angles.
 */

export class Point {
    constructor(x = 0.0, y = 0.0, z = 0.0, v = 1.0) {
        this.x = Number(x) || 0.0;
        this.y = Number(y) || 0.0;
        this.z = Number(z) || 0.0;
        this.v = v !== undefined && v !== null ? Number(v) : 1.0;
    }
}

export function toPoint(p) {
    if (!p) return new Point(0, 0, 0, 0);
    if (p instanceof Point) return p;
    if (typeof p === 'object') {
        const x = p.x ?? 0.0;
        const y = p.y ?? 0.0;
        const z = p.z ?? 0.0;
        const v = p.visibility ?? p.v ?? 1.0;
        return new Point(x, y, z, v);
    }
    if (Array.isArray(p)) {
        return new Point(p[0] ?? 0.0, p[1] ?? 0.0, p[2] ?? 0.0, p[3] ?? 1.0);
    }
    return new Point(0, 0, 0, 0);
}

export function calculateAngle3D(pointA, pointB, pointC) {
    const a = toPoint(pointA);
    const b = toPoint(pointB);
    const c = toPoint(pointC);

    // Vector BA = A - B
    const vBaX = a.x - b.x;
    const vBaY = a.y - b.y;
    const vBaZ = a.z - b.z;

    // Vector BC = C - B
    const vBcX = c.x - b.x;
    const vBcY = c.y - b.y;
    const vBcZ = c.z - b.z;

    // Dot product
    const dotProduct = (vBaX * vBcX) + (vBaY * vBcY) + (vBaZ * vBcZ);

    // Magnitudes
    const magBa = Math.sqrt((vBaX * vBaX) + (vBaY * vBaY) + (vBaZ * vBaZ));
    const magBc = Math.sqrt((vBcX * vBcX) + (vBcY * vBcY) + (vBcZ * vBcZ));

    if (magBa === 0.0 || magBc === 0.0) {
        return 0.0;
    }

    // Guard against floating point rounding issues outside [-1.0, 1.0]
    const cosine = Math.max(-1.0, Math.min(1.0, dotProduct / (magBa * magBc)));
    const radians = Math.acos(cosine);
    return radians * (180.0 / Math.PI);
}

export function calculateAngle2D(pointA, pointB, pointC, aspectRatio = 1.0) {
    const a = toPoint(pointA);
    const b = toPoint(pointB);
    const c = toPoint(pointC);
    const sx = Number(aspectRatio) > 0 ? Number(aspectRatio) : 1.0;

    // Vector BA = A - B (aspect-corrected X)
    const vBaX = (a.x - b.x) * sx;
    const vBaY = a.y - b.y;

    // Vector BC = C - B (aspect-corrected X)
    const vBcX = (c.x - b.x) * sx;
    const vBcY = c.y - b.y;

    const dotProduct = (vBaX * vBcX) + (vBaY * vBcY);
    const magBa = Math.hypot(vBaX, vBaY);
    const magBc = Math.hypot(vBcX, vBcY);

    if (magBa === 0.0 || magBc === 0.0) {
        return 0.0;
    }

    const cosine = Math.max(-1.0, Math.min(1.0, dotProduct / (magBa * magBc)));
    const radians = Math.acos(cosine);
    return radians * (180.0 / Math.PI);
}

export function euclideanDistance3D(pointA, pointB) {
    const a = toPoint(pointA);
    const b = toPoint(pointB);
    return Math.sqrt(
        Math.pow(a.x - b.x, 2) +
        Math.pow(a.y - b.y, 2) +
        Math.pow(a.z - b.z, 2)
    );
}

export function euclideanDistance2D(pointA, pointB) {
    const a = toPoint(pointA);
    const b = toPoint(pointB);
    return Math.sqrt(
        Math.pow(a.x - b.x, 2) +
        Math.pow(a.y - b.y, 2)
    );
}
