"""
Kinematics and 3D Vector Geometry for Pose Analysis.
Calculates 3D joint angles using X, Y, and Z (depth) coordinates to compensate for oblique camera angles.
"""
import math
from typing import Any, Tuple


def _extract_xyz(point: Any) -> Tuple[float, float, float]:
    """Extract (x, y, z) from MediaPipe Landmark, dictionary, or sequence."""
    if hasattr(point, 'x') and hasattr(point, 'y'):
        z = getattr(point, 'z', 0.0)
        return float(point.x), float(point.y), float(z)
    elif isinstance(point, dict):
        return float(point.get('x', 0.0)), float(point.get('y', 0.0)), float(point.get('z', 0.0))
    elif isinstance(point, (list, tuple)):
        x = float(point[0])
        y = float(point[1])
        z = float(point[2]) if len(point) > 2 else 0.0
        return x, y, z
    raise TypeError(f"Unsupported point structure: {type(point)}")


def calculate_angle_3d(point_a: Any, point_b: Any, point_c: Any) -> float:
    """
    Calculate the 3D angle (in degrees) at vertex point_b between vectors BA and BC.
    Formula:
        cos(theta) = (BA . BC) / (|BA| * |BC|)
    Compensates for depth differences (z) to handle angled standing relative to camera.
    """
    ax, ay, az = _extract_xyz(point_a)
    bx, by, bz = _extract_xyz(point_b)
    cx, cy, cz = _extract_xyz(point_c)

    # Vector BA = A - B
    v_ba_x = ax - bx
    v_ba_y = ay - by
    v_ba_z = az - bz

    # Vector BC = C - B
    v_bc_x = cx - bx
    v_bc_y = cy - by
    v_bc_z = cz - bz

    # Dot product
    dot_product = (v_ba_x * v_bc_x) + (v_ba_y * v_bc_y) + (v_ba_z * v_bc_z)

    # Magnitudes
    mag_ba = math.sqrt((v_ba_x ** 2) + (v_ba_y ** 2) + (v_ba_z ** 2))
    mag_bc = math.sqrt((v_bc_x ** 2) + (v_bc_y ** 2) + (v_bc_z ** 2))

    if mag_ba == 0.0 or mag_bc == 0.0:
        return 0.0

    # Guard against float rounding precision issues outside [-1.0, 1.0]
    cosine = max(-1.0, min(1.0, dot_product / (mag_ba * mag_bc)))
    radians = math.acos(cosine)
    return math.degrees(radians)


def euclidean_distance_3d(point_a: Any, point_b: Any) -> float:
    """Calculate 3D Euclidean distance between two points."""
    ax, ay, az = _extract_xyz(point_a)
    bx, by, bz = _extract_xyz(point_b)
    return math.sqrt((ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2)


def euclidean_distance_2d(point_a: Any, point_b: Any) -> float:
    """Calculate 2D Euclidean distance in the image plane (X, Y)."""
    ax, ay, _ = _extract_xyz(point_a)
    bx, by, _ = _extract_xyz(point_b)
    return math.sqrt((ax - bx) ** 2 + (ay - by) ** 2)
