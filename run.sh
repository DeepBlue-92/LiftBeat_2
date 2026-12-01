#!/usr/bin/env bash
# Do not exit silently on error, keep terminal window open!
set -E

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"
cd "$SCRIPT_DIR"

export MPLCONFIGDIR="/tmp"

# Free port 5000 if a previous instance is still running in the background
echo "[INFO] Prüfe Port 5000..."
fuser -k 5000/tcp 2>/dev/null || pkill -f "python3.*app.py" 2>/dev/null || true
find "$SCRIPT_DIR" -name "*.pyc" -delete 2>/dev/null || true
find "$SCRIPT_DIR" -name "__pycache__" -type d -exec rm -rf {} + 2>/dev/null || true
sleep 1

# Trap errors so the terminal window doesn't instantly close on failure
error_handler() {
    echo ""
    echo "=========================================================="
    echo " [FEHLER] Ein Problem ist beim Starten aufgetreten."
    echo "=========================================================="
    echo "Drücke ENTER, um dieses Fenster zu schließen..."
    read -r
    exit 1
}
trap error_handler ERR

echo "=========================================================="
echo " Starting Kettlebell Rep Counter on Raspberry Pi 400"
echo "=========================================================="

VENV_DIR="$SCRIPT_DIR/venv"

# Create virtual environment if missing
if [ ! -d "$VENV_DIR" ]; then
    echo "[SETUP] Erstelle Python Virtual Environment (venv)..."
    python3 -m venv "$VENV_DIR"
    echo "[SETUP] Installiere Abhängigkeiten..."
    "$VENV_DIR/bin/pip" install --upgrade pip
    "$VENV_DIR/bin/pip" install -r "$SCRIPT_DIR/requirements.txt"
fi

# Ensure pose model file is present
MODEL_FILE="$SCRIPT_DIR/pose_landmarker_lite.task"
if [ ! -f "$MODEL_FILE" ] || [ ! -s "$MODEL_FILE" ]; then
    echo "[SETUP] Lade MediaPipe Pose Lite Modell herunter..."
    curl -s -L "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task" -o "$MODEL_FILE"
fi

# Activate virtual environment
source "$VENV_DIR/bin/activate"

# Check camera hardware availability
if [ ! -e /dev/video0 ]; then
    echo "[HINWEIS] /dev/video0 nicht gefunden. Starte im Simulations-/Test-Modus."
fi

# Launch backend application
echo "[INFO] Starte Kettlebell Counter Server auf Port 5000..."
python3 "$SCRIPT_DIR/app.py"

echo ""
echo "Server beendet. Drücke ENTER zum Schließen..."
read -r
