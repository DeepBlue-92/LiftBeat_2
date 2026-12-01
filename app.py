"""
Flask + Flask-SocketIO Main Server.
Provides routes for Smart-TV Dashboard (/) and Smartphone Remote (/remote).
Runs 10-15 FPS background loop streaming skeletal coordinates & rep telemetry.
Includes zero-lag low-overhead webcam preview during calibration in idle mode.
"""
import time
import socket
import logging
import io
import base64
from threading import Thread, Event
from flask import Flask, render_template, jsonify, Response
from flask_socketio import SocketIO, emit
import cv2
import qrcode
import qrcode.image.svg

import config
from engine.camera import CameraCapture
from engine.pose_detector import PoseDetector, POSE_CONNECTIONS
from engine.rep_counter import KettlebellRepCounter
from engine.session import WorkoutSession

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger(__name__)

app = Flask(__name__)
app.config['SECRET_KEY'] = 'kettlebell-pi400-secret'
app.config['TEMPLATES_AUTO_RELOAD'] = True
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0
app.jinja_env.auto_reload = True
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='threading')

# Core engine singletons
camera = CameraCapture(camera_index=config.CAMERA_INDEX)
pose_detector = PoseDetector()
rep_counter = KettlebellRepCounter()
session = WorkoutSession()

worker_stop_event = Event()
worker_thread = None


def get_local_ip() -> str:
    """Detect LAN IP address of Raspberry Pi."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))
        ip = s.getsockname()[0]
    except Exception:
        ip = '127.0.0.1'
    finally:
        s.close()
    return ip


def generate_qr_svg_string(url: str) -> str:
    """Helper to generate crisp vector SVG QR code string."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return buf.getvalue().decode('utf-8')


def background_telemetry_loop():
    """
    Background loop running at TELEMETRY_FPS (10-15 FPS).
    Reads camera frame, processes pose, updates rep counter, and emits JSON telemetry.
    In idle mode, streams a downscaled base64 JPEG for visual camera alignment.
    During workouts, video streaming is completely stopped to save Raspberry Pi CPU.
    """
    logger.info(f"Telemetry loop started at {config.TELEMETRY_FPS} FPS.")
    frame_counter = 0

    while not worker_stop_event.is_set():
        loop_start = time.time()
        frame_counter += 1

        try:
            frame = camera.read_frame()
            landmarks = None
            if frame is not None:
                landmarks = pose_detector.detect(frame)

            # Process repetitions only if session is actively running
            rep_event = None
            if session.status == "running":
                rep_event, _ = rep_counter.process(landmarks)

            # Update session timer / rep goals
            session_event, session_data = session.tick(rep_counter.total_reps)

            # Visual alignment preview: transmit lightweight JPEG only in idle calibration mode
            preview_image = None
            if session.status == "idle" and frame is not None and (frame_counter % 2 == 0):
                try:
                    small_frame = cv2.resize(frame, (320, 240))
                    _, encoded = cv2.imencode('.jpg', small_frame, [cv2.IMWRITE_JPEG_QUALITY, 55])
                    preview_image = "data:image/jpeg;base64," + base64.b64encode(encoded).decode('ascii')
                except Exception as e:
                    logger.debug(f"Preview encode error: {e}")

            # Determine primary event (rep, switch, or finished)
            broadcast_event = rep_event or session_event

            # Build telemetry payload
            stats = rep_counter.get_stats()
            telemetry = {
                "skeleton": landmarks,
                "preview_image": preview_image,
                "camera_connected": camera.is_connected,
                "reps": {
                    "total": stats["total_reps"],
                    "left": stats["left_reps"],
                    "right": stats["right_reps"],
                    "hand_switches": stats["hand_switches"]
                },
                "active_arm": stats["active_arm"],
                "state": stats["state"],
                "metrics": stats["metrics"],
                "session": session_data,
                "event": broadcast_event
            }

            # Broadcast telemetry to all connected clients
            socketio.emit('telemetry', telemetry)
        except Exception as e:
            logger.error(f"Error in telemetry loop: {e}", exc_info=True)

        # Maintain 10-15 FPS sleep interval
        elapsed = time.time() - loop_start
        sleep_time = max(0.005, config.FRAME_INTERVAL - elapsed)
        time.sleep(sleep_time)


# --- HTTP Routes & Cache Busting ---

@app.after_request
def add_no_cache_headers(response):
    """Ensure browsers and Raspberry Pi Chromium never cache dynamic UI scripts or styles."""
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response


@app.route('/')
def tv_dashboard():
    """Smart-TV Dashboard page with inlined SVG QR code."""
    lan_ip = get_local_ip()
    remote_url = f"http://{lan_ip}:{config.SERVER_PORT}/remote"
    qr_svg = generate_qr_svg_string(remote_url)
    return render_template(
        'tv.html',
        remote_url=remote_url,
        lan_ip=lan_ip,
        qr_svg=qr_svg,
        connections=POSE_CONNECTIONS
    )


@app.route('/remote')
def smartphone_remote():
    """Smartphone Remote control page."""
    return render_template('remote.html')


@app.route('/qr.svg')
def qr_code_svg():
    """Generates standalone vector SVG QR code."""
    lan_ip = get_local_ip()
    remote_url = f"http://{lan_ip}:{config.SERVER_PORT}/remote"
    svg_data = generate_qr_svg_string(remote_url)
    return Response(svg_data, mimetype='image/svg+xml')


@app.route('/api/info')
def api_info():
    """System information endpoint."""
    return jsonify({
        "ip": get_local_ip(),
        "port": config.SERVER_PORT,
        "remote_url": f"http://{get_local_ip()}:{config.SERVER_PORT}/remote",
        "fps_target": config.TELEMETRY_FPS,
        "resolution": f"{config.FRAME_WIDTH}x{config.FRAME_HEIGHT}",
        "session": session.tick(rep_counter.total_reps)[1],
        "reps": rep_counter.get_stats(),
        "camera_connected": camera.is_connected
    })


# --- WebSocket Event Handlers ---

@socketio.on('connect')
def handle_connect():
    logger.info("Client connected to WebSocket.")
    emit('session_update', session.tick(rep_counter.total_reps)[1])


@socketio.on('configure_session')
def handle_configure(data):
    mode = data.get('mode', 'time')
    target = data.get('target', 300)
    session.configure(mode, target)
    logger.info(f"Session configured: mode={mode}, target={target}")
    socketio.emit('session_update', session.tick(rep_counter.total_reps)[1])


@socketio.on('start_countdown')
def handle_start_countdown():
    logger.info("5s countdown started.")
    socketio.emit('countdown_started', {'duration': 5})


@socketio.on('cancel_countdown')
def handle_cancel_countdown():
    logger.info("Countdown cancelled.")
    socketio.emit('countdown_cancelled')


@socketio.on('start_session')
def handle_start():
    rep_counter.reset()
    session.start()
    logger.info("Workout session started.")
    socketio.emit('session_started', session.tick(rep_counter.total_reps)[1])


@socketio.on('pause_session')
def handle_pause():
    session.pause()
    logger.info("Workout session paused.")
    socketio.emit('session_paused', session.tick(rep_counter.total_reps)[1])


@socketio.on('resume_session')
def handle_resume():
    session.resume()
    logger.info("Workout session resumed.")
    socketio.emit('session_resumed', session.tick(rep_counter.total_reps)[1])


@socketio.on('stop_session')
def handle_stop():
    session.stop()
    logger.info("Workout session stopped.")
    socketio.emit('session_stopped', session.tick(rep_counter.total_reps)[1])


@socketio.on('reset_session')
def handle_reset():
    rep_counter.reset()
    session.reset()
    logger.info("Workout session reset.")
    socketio.emit('session_reset', session.tick(rep_counter.total_reps)[1])


@socketio.on('reload_tv')
def handle_reload_tv():
    logger.info("Remote requested TV reload.")
    socketio.emit('reload_tv')


@socketio.on('set_view_mode')
def handle_set_view_mode(data):
    mode = data.get('mode', 'instrument')
    logger.info(f"View mode toggled: {mode}")
    socketio.emit('view_mode_changed', {'mode': mode})


def start_server():
    """Start camera, telemetry worker, and server."""
    camera.start()
    global worker_thread
    worker_stop_event.clear()
    worker_thread = Thread(target=background_telemetry_loop, daemon=True)
    worker_thread.start()

    logger.info(f"Starting server on http://{get_local_ip()}:{config.SERVER_PORT}")
    socketio.run(app, host=config.SERVER_HOST, port=config.SERVER_PORT, debug=False, allow_unsafe_werkzeug=True)


if __name__ == '__main__':
    start_server()
