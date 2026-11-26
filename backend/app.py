from flask import Flask, request, jsonify, session, g
import numpy as np
import json
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad, unpad
import base64
import time
import hashlib
import hmac
import os
import re
import secrets
import tempfile
import threading
from datetime import datetime
from datetime import timedelta
from functools import wraps
import shutil

app = Flask(__name__)

STORAGE_DIR = os.path.abspath(os.environ.get("CLINICAL_DIAGNOSES_STORAGE_DIR", "./storage"))
TRASH_DIR = os.path.abspath(os.environ.get("CLINICAL_DIAGNOSES_TRASH_DIR", "./trash"))
os.makedirs(STORAGE_DIR, exist_ok=True)
os.makedirs(TRASH_DIR, exist_ok=True)

AUTH_DIR = os.path.join(STORAGE_DIR, ".auth")
USERS_FILE = os.path.join(AUTH_DIR, "users.json")
PASSWORD_REQUESTS_FILE = os.path.join(AUTH_DIR, "password_requests.json")
SESSION_KEY_FILE = os.path.join(AUTH_DIR, "session.key")
USERS_LOCK = threading.RLock()
PASSWORD_HASH_ITERATIONS = 600_000
MIN_PASSWORD_LENGTH = 12

os.makedirs(AUTH_DIR, mode=0o700, exist_ok=True)


def load_session_secret():
    configured_secret = os.environ.get("CLINICAL_DIAGNOSES_SECRET_KEY")
    if configured_secret:
        return configured_secret

    try:
        with open(SESSION_KEY_FILE, "r", encoding="ascii") as secret_file:
            return secret_file.read().strip()
    except FileNotFoundError:
        pass

    generated_secret = secrets.token_urlsafe(48)
    try:
        file_descriptor = os.open(SESSION_KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(file_descriptor, "w", encoding="ascii") as secret_file:
            secret_file.write(generated_secret)
        return generated_secret
    except FileExistsError:
        with open(SESSION_KEY_FILE, "r", encoding="ascii") as secret_file:
            return secret_file.read().strip()


app.config.update(
    SECRET_KEY=load_session_secret(),
    SESSION_COOKIE_NAME="clinical_diagnoses_session",
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Strict",
    SESSION_COOKIE_SECURE=os.environ.get("CLINICAL_DIAGNOSES_COOKIE_SECURE", "0").lower() in ("1", "true", "yes"),
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
)


# Las contraseñas iniciales se entregan al operador fuera del repositorio.
# Se obliga a cambiarlas en el primer acceso. Solo se guardan hashes PBKDF2.
INITIAL_USERS = [
    {
        "username": "omsuburg",
        "display_name": "Oscar Muñoz",
        "role": "doctor",
        "active": True,
        "must_change_password": True,
        "password_hash": "pbkdf2_sha256$600000$9bef3caca7437ffa82b386581b6d3752$_2LAqoZSohNYdfaMpDCCbED80fKWTJZce0RannohzVY",
    },
    {
        "username": "nfazu",
        "display_name": "Nicole Azú",
        "role": "doctor",
        "active": True,
        "must_change_password": True,
        "password_hash": "pbkdf2_sha256$600000$8a9d3cc1a83b9813ba81ac443d1ef7c9$RBfZZVyOwXBjjJps6kzMfbXOhx8K44NB__a2RVhadHI",
    },
    {
        "username": "jvvera",
        "display_name": "José Vera",
        "role": "doctor",
        "active": True,
        "must_change_password": True,
        "password_hash": "pbkdf2_sha256$600000$135560c3bd3fbc9716114dbfafc9db31$qskxxe6-Vpv0BthmpRNC48QT0n9219T5hI6XQL8w8U0",
    },
    {
        "username": "admin",
        "display_name": "Administrador",
        "role": "admin",
        "active": True,
        "must_change_password": True,
        "password_hash": "pbkdf2_sha256$600000$971f270337be50509151a5ac8b2c74d7$Mlbq2iG7U-cxgprwj31BU4YsQAcJS4zlqudwE1_BrtA",
    },
]


def save_users(users):
    with USERS_LOCK:
        os.makedirs(AUTH_DIR, mode=0o700, exist_ok=True)
        file_descriptor, temporary_path = tempfile.mkstemp(prefix=".users-", suffix=".tmp", dir=AUTH_DIR)
        try:
            with os.fdopen(file_descriptor, "w", encoding="utf-8") as users_file:
                json.dump(users, users_file, ensure_ascii=False, indent=2)
                users_file.flush()
                os.fsync(users_file.fileno())
            os.chmod(temporary_path, 0o600)
            os.replace(temporary_path, USERS_FILE)
        finally:
            if os.path.exists(temporary_path):
                os.remove(temporary_path)


def load_users():
    with USERS_LOCK:
        with open(USERS_FILE, "r", encoding="utf-8") as users_file:
            data = json.load(users_file)
        if not isinstance(data, list):
            raise ValueError("El archivo local de usuarios tiene un formato inválido")
        return data


def initialize_users():
    if os.path.exists(USERS_FILE):
        return
    with USERS_LOCK:
        if not os.path.exists(USERS_FILE):
            save_users(INITIAL_USERS)


def load_password_requests():
    with USERS_LOCK:
        try:
            with open(PASSWORD_REQUESTS_FILE, "r", encoding="utf-8") as requests_file:
                data = json.load(requests_file)
        except FileNotFoundError:
            return []
        if not isinstance(data, list):
            raise ValueError("El archivo local de solicitudes de contraseña tiene un formato inválido")
        return data


def save_password_requests(password_requests):
    with USERS_LOCK:
        os.makedirs(AUTH_DIR, mode=0o700, exist_ok=True)
        file_descriptor, temporary_path = tempfile.mkstemp(prefix=".password-requests-", suffix=".tmp", dir=AUTH_DIR)
        try:
            with os.fdopen(file_descriptor, "w", encoding="utf-8") as requests_file:
                json.dump(password_requests, requests_file, ensure_ascii=False, indent=2)
                requests_file.flush()
                os.fsync(requests_file.fileno())
            os.chmod(temporary_path, 0o600)
            os.replace(temporary_path, PASSWORD_REQUESTS_FILE)
        finally:
            if os.path.exists(temporary_path):
                os.remove(temporary_path)


def initialize_password_requests():
    with USERS_LOCK:
        if not os.path.exists(PASSWORD_REQUESTS_FILE):
            save_password_requests([])


def hash_password(password):
    salt = secrets.token_hex(16)
    derived = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt), PASSWORD_HASH_ITERATIONS
    )
    encoded = base64.urlsafe_b64encode(derived).decode("ascii").rstrip("=")
    return f"pbkdf2_sha256${PASSWORD_HASH_ITERATIONS}${salt}${encoded}"


def verify_password(password, stored_hash):
    try:
        algorithm, iterations_text, salt, expected = stored_hash.split("$", 3)
        iterations = int(iterations_text)
        if algorithm != "pbkdf2_sha256" or not 100_000 <= iterations <= 2_000_000:
            return False
        derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), iterations)
        actual = base64.urlsafe_b64encode(derived).decode("ascii").rstrip("=")
        return hmac.compare_digest(actual, expected)
    except (AttributeError, TypeError, ValueError):
        return False


def public_user(user):
    return {
        "username": user["username"],
        "display_name": user["display_name"],
        "role": user["role"],
        "active": user["active"],
        "must_change_password": user.get("must_change_password", False),
    }


def public_password_request(password_request):
    return {
        "request_id": password_request["request_id"],
        "username": password_request["username"],
        "display_name": password_request["display_name"],
        "reason": password_request.get("reason", ""),
        "status": password_request["status"],
        "created_at": password_request["created_at"],
        "reviewed_at": password_request.get("reviewed_at"),
        "reviewed_by": password_request.get("reviewed_by"),
        "resolution_note": password_request.get("resolution_note", ""),
    }


def find_user(users, username):
    return next((user for user in users if user.get("username") == username), None)


def login_required(handler):
    @wraps(handler)
    def wrapped(*args, **kwargs):
        username = session.get("username")
        if not username:
            return jsonify({"error": "Inicia sesión para continuar"}), 401
        user = find_user(load_users(), username)
        if (
            not user
            or not user.get("active")
            or session.get("auth_version", 0) != user.get("auth_version", 0)
        ):
            session.clear()
            return jsonify({"error": "La sesión ya no es válida"}), 401
        allowed_during_password_setup = {
            "current_session",
            "change_password",
            "my_password_change_request",
            "create_password_change_request",
        }
        if user.get("must_change_password") and handler.__name__ not in allowed_during_password_setup:
            return jsonify({"error": "Debes cambiar la contraseña temporal antes de continuar"}), 403
        g.current_user = user
        return handler(*args, **kwargs)
    return wrapped


def admin_required(handler):
    @wraps(handler)
    @login_required
    def wrapped(*args, **kwargs):
        if g.current_user.get("role") != "admin":
            return jsonify({"error": "Se requiere una cuenta de administrador"}), 403
        return handler(*args, **kwargs)
    return wrapped


initialize_users()
initialize_password_requests()

# ---------- utilidades demo (NO usar en prod tal cual) ----------
def xor_encrypt(data: str, key: str) -> str:
    return ''.join(str(int(d) ^ int(k)) for d, k in zip(data, key))

def text_to_binary(text: str) -> str:
    return ''.join(format(ord(char), '08b') for char in text)

def json_to_binary(obj) -> str:
    return text_to_binary(json.dumps(obj, ensure_ascii=False))

# ---------- Validación cédula Ecuador (10 dígitos) ----------
def validar_cedula_ec(cedula: str) -> bool:
    if not cedula or len(cedula) != 10 or not cedula.isdigit():
        return False
    prov = int(cedula[:2]); tercero = int(cedula[2])
    if prov < 1 or prov > 24: return False
    if tercero > 5: return False
    coef = [2,1,2,1,2,1,2,1,2]
    total = 0
    for i in range(9):
        val = int(cedula[i]) * coef[i]
        if val > 9: val -= 9
        total += val
    digito_calc = (10 - (total % 10)) % 10
    return digito_calc == int(cedula[9])

# ---------- healthcheck ----------
@app.route("/healthz", methods=["GET"])
def healthz():
    return "ok", 200


# ---------- autenticación y administración local de usuarios ----------
@app.route("/api/auth/login", methods=["POST"])
def login():
    payload = request.get_json(silent=True) or {}
    username = str(payload.get("username", "")).strip().lower()
    password = payload.get("password", "")
    if not isinstance(password, str) or len(password) > 1024:
        return jsonify({"error": "Usuario o contraseña incorrectos"}), 401

    user = find_user(load_users(), username)
    if not user or not user.get("active") or not verify_password(password, user.get("password_hash", "")):
        return jsonify({"error": "Usuario o contraseña incorrectos"}), 401

    session.clear()
    session.permanent = True
    session["username"] = user["username"]
    session["auth_version"] = user.get("auth_version", 0)
    return jsonify({"user": public_user(user)}), 200


@app.route("/api/auth/me", methods=["GET"])
@login_required
def current_session():
    return jsonify({"user": public_user(g.current_user)}), 200


@app.route("/api/auth/logout", methods=["POST"])
def logout():
    session.clear()
    response = jsonify({"status": "logged_out"})
    response.delete_cookie(app.config["SESSION_COOKIE_NAME"], path="/")
    return response, 200


@app.route("/api/auth/password", methods=["POST"])
@login_required
def change_password():
    payload = request.get_json(silent=True) or {}
    current_password = payload.get("current_password", "")
    new_password = payload.get("new_password", "")
    if not isinstance(current_password, str) or not isinstance(new_password, str):
        return jsonify({"error": "Los campos de contraseña son inválidos"}), 400
    if len(new_password) < MIN_PASSWORD_LENGTH:
        return jsonify({"error": f"La contraseña debe tener al menos {MIN_PASSWORD_LENGTH} caracteres"}), 400
    if len(new_password) > 256:
        return jsonify({"error": "La contraseña es demasiado larga"}), 400

    with USERS_LOCK:
        users = load_users()
        user = find_user(users, g.current_user["username"])
        if not user or not user.get("active"):
            session.clear()
            return jsonify({"error": "La sesión ya no es válida"}), 401
        if user.get("role") != "admin" and not (
            user.get("role") == "doctor" and user.get("must_change_password")
        ):
            return jsonify({"error": "Los doctores solo pueden cambiar la contraseña temporal durante el primer acceso; después deben solicitarlo al administrador"}), 403
        if not verify_password(current_password, user.get("password_hash", "")):
            return jsonify({"error": "La contraseña actual no es correcta"}), 400
        if verify_password(new_password, user["password_hash"]):
            return jsonify({"error": "La nueva contraseña debe ser distinta a la actual"}), 400
        user["password_hash"] = hash_password(new_password)
        user["must_change_password"] = False
        save_users(users)

    return jsonify({"user": public_user(user)}), 200


@app.route("/api/auth/password-request", methods=["GET"])
@login_required
def my_password_change_request():
    if g.current_user.get("role") != "doctor":
        return jsonify({"error": "Solo los doctores pueden enviar solicitudes de cambio de contraseña"}), 403
    requests_for_user = [
        item for item in load_password_requests()
        if item.get("username") == g.current_user["username"]
    ]
    requests_for_user.sort(key=lambda item: item.get("created_at", 0), reverse=True)
    latest = public_password_request(requests_for_user[0]) if requests_for_user else None
    return jsonify({"request": latest}), 200


@app.route("/api/auth/password-request", methods=["POST"])
@login_required
def create_password_change_request():
    if g.current_user.get("role") != "doctor":
        return jsonify({"error": "Solo los doctores pueden enviar solicitudes de cambio de contraseña"}), 403

    payload = request.get_json(silent=True) or {}
    reason = payload.get("reason", "")
    if not isinstance(reason, str) or len(reason.strip()) > 500:
        return jsonify({"error": "El motivo debe tener como máximo 500 caracteres"}), 400

    with USERS_LOCK:
        password_requests = load_password_requests()
        existing = next((
            item for item in password_requests
            if item.get("username") == g.current_user["username"] and item.get("status") == "pending"
        ), None)
        if existing:
            return jsonify({"error": "Ya tienes una solicitud pendiente de revisión"}), 409

        password_request = {
            "request_id": secrets.token_hex(12),
            "username": g.current_user["username"],
            "display_name": g.current_user["display_name"],
            "reason": reason.strip(),
            "status": "pending",
            "created_at": int(time.time()),
            "reviewed_at": None,
            "reviewed_by": None,
            "resolution_note": "",
        }
        password_requests.append(password_request)
        save_password_requests(password_requests)

    return jsonify({"request": public_password_request(password_request)}), 201


@app.route("/api/admin/password-requests", methods=["GET"])
@admin_required
def list_password_change_requests():
    password_requests = load_password_requests()
    password_requests.sort(
        key=lambda item: (item.get("status") != "pending", -item.get("created_at", 0))
    )
    return jsonify({"requests": [public_password_request(item) for item in password_requests]}), 200


@app.route("/api/admin/password-requests/<request_id>/approve", methods=["POST"])
@admin_required
def approve_password_change_request(request_id):
    payload = request.get_json(silent=True) or {}
    new_password = payload.get("new_password", "")
    if not isinstance(new_password, str) or len(new_password) < MIN_PASSWORD_LENGTH or len(new_password) > 256:
        return jsonify({"error": f"La nueva contraseña debe tener entre {MIN_PASSWORD_LENGTH} y 256 caracteres"}), 400

    with USERS_LOCK:
        password_requests = load_password_requests()
        password_request = next((item for item in password_requests if item.get("request_id") == request_id), None)
        if not password_request:
            return jsonify({"error": "Solicitud no encontrada"}), 404
        if password_request.get("status") != "pending":
            return jsonify({"error": "La solicitud ya fue revisada"}), 409

        users = load_users()
        user = find_user(users, password_request["username"])
        if not user or not user.get("active") or user.get("role") != "doctor":
            return jsonify({"error": "La cuenta del doctor no existe o está desactivada"}), 409

        user["password_hash"] = hash_password(new_password)
        user["must_change_password"] = False
        user["auth_version"] = user.get("auth_version", 0) + 1
        password_request["status"] = "approved"
        password_request["reviewed_at"] = int(time.time())
        password_request["reviewed_by"] = g.current_user["username"]
        password_request["resolution_note"] = "El administrador estableció una nueva contraseña."
        save_users(users)
        save_password_requests(password_requests)

    return jsonify({
        "request": public_password_request(password_request),
        "user": public_user(user),
    }), 200


@app.route("/api/admin/password-requests/<request_id>/reject", methods=["POST"])
@admin_required
def reject_password_change_request(request_id):
    payload = request.get_json(silent=True) or {}
    note = payload.get("note", "")
    if not isinstance(note, str) or len(note.strip()) > 500:
        return jsonify({"error": "La nota debe tener como máximo 500 caracteres"}), 400

    with USERS_LOCK:
        password_requests = load_password_requests()
        password_request = next((item for item in password_requests if item.get("request_id") == request_id), None)
        if not password_request:
            return jsonify({"error": "Solicitud no encontrada"}), 404
        if password_request.get("status") != "pending":
            return jsonify({"error": "La solicitud ya fue revisada"}), 409

        password_request["status"] = "rejected"
        password_request["reviewed_at"] = int(time.time())
        password_request["reviewed_by"] = g.current_user["username"]
        password_request["resolution_note"] = note.strip()
        save_password_requests(password_requests)

    return jsonify({"request": public_password_request(password_request)}), 200


@app.route("/api/admin/users", methods=["GET"])
@admin_required
def list_users():
    users = load_users()
    users.sort(key=lambda user: (user.get("role") != "admin", user.get("display_name", "").casefold()))
    return jsonify({"users": [public_user(user) for user in users]}), 200


@app.route("/api/admin/users", methods=["POST"])
@admin_required
def create_user():
    payload = request.get_json(silent=True) or {}
    username = str(payload.get("username", "")).strip().lower()
    display_name = str(payload.get("display_name", "")).strip()
    role = payload.get("role")
    password = payload.get("password", "")

    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,31}", username):
        return jsonify({"error": "El usuario debe tener 3–32 caracteres: letras minúsculas, números, punto, guion o guion bajo"}), 400
    if not display_name or len(display_name) > 100:
        return jsonify({"error": "Ingresa un nombre de hasta 100 caracteres"}), 400
    if role not in ("doctor", "admin"):
        return jsonify({"error": "El perfil debe ser doctor o administrador"}), 400
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH or len(password) > 256:
        return jsonify({"error": f"La contraseña inicial debe tener entre {MIN_PASSWORD_LENGTH} y 256 caracteres"}), 400

    with USERS_LOCK:
        users = load_users()
        if find_user(users, username):
            return jsonify({"error": "Ese nombre de usuario ya existe"}), 409
        user = {
            "username": username,
            "display_name": display_name,
            "role": role,
            "active": True,
            "must_change_password": True,
            "auth_version": 0,
            "password_hash": hash_password(password),
        }
        users.append(user)
        save_users(users)
    return jsonify({"user": public_user(user)}), 201


@app.route("/api/admin/users/<username>", methods=["PATCH"])
@admin_required
def update_user(username):
    payload = request.get_json(silent=True) or {}
    username = username.strip().lower()
    with USERS_LOCK:
        users = load_users()
        user = find_user(users, username)
        if not user:
            return jsonify({"error": "Usuario no encontrado"}), 404

        if "display_name" in payload:
            display_name = str(payload["display_name"]).strip()
            if not display_name or len(display_name) > 100:
                return jsonify({"error": "Ingresa un nombre de hasta 100 caracteres"}), 400
            user["display_name"] = display_name
        if "role" in payload:
            if payload["role"] not in ("doctor", "admin"):
                return jsonify({"error": "El perfil debe ser doctor o administrador"}), 400
            if username == g.current_user["username"] and payload["role"] != "admin":
                return jsonify({"error": "No puedes quitarte tu propio perfil de administrador"}), 400
            user["role"] = payload["role"]
        if "active" in payload:
            if not isinstance(payload["active"], bool):
                return jsonify({"error": "El estado activo debe ser verdadero o falso"}), 400
            if username == g.current_user["username"] and not payload["active"]:
                return jsonify({"error": "No puedes desactivar tu propia cuenta"}), 400
            user["active"] = payload["active"]

        if not any(item.get("role") == "admin" and item.get("active") for item in users):
            return jsonify({"error": "Debe permanecer al menos un administrador activo"}), 400
        save_users(users)
    return jsonify({"user": public_user(user)}), 200


@app.route("/api/admin/users/<username>/password", methods=["POST"])
@admin_required
def reset_user_password(username):
    payload = request.get_json(silent=True) or {}
    password = payload.get("password", "")
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH or len(password) > 256:
        return jsonify({"error": f"La nueva contraseña debe tener entre {MIN_PASSWORD_LENGTH} y 256 caracteres"}), 400

    with USERS_LOCK:
        users = load_users()
        user = find_user(users, username.strip().lower())
        if not user:
            return jsonify({"error": "Usuario no encontrado"}), 404
        user["password_hash"] = hash_password(password)
        user["must_change_password"] = False
        user["auth_version"] = user.get("auth_version", 0) + 1
        if user["username"] == g.current_user["username"]:
            session["auth_version"] = user["auth_version"]
        save_users(users)

        password_requests = load_password_requests()
        resolved_requests = False
        for password_request in password_requests:
            if password_request.get("username") == user["username"] and password_request.get("status") == "pending":
                password_request["status"] = "approved"
                password_request["reviewed_at"] = int(time.time())
                password_request["reviewed_by"] = g.current_user["username"]
                password_request["resolution_note"] = "El administrador estableció una nueva contraseña."
                resolved_requests = True
        if resolved_requests:
            save_password_requests(password_requests)
    return jsonify({"user": public_user(user)}), 200


@app.route("/api/admin/users/<username>", methods=["DELETE"])
@admin_required
def delete_user(username):
    username = username.strip().lower()
    if username == g.current_user["username"]:
        return jsonify({"error": "No puedes eliminar la cuenta con la que iniciaste sesión"}), 400
    with USERS_LOCK:
        users = load_users()
        user = find_user(users, username)
        if not user:
            return jsonify({"error": "Usuario no encontrado"}), 404
        remaining = [item for item in users if item["username"] != username]
        if not any(item.get("role") == "admin" and item.get("active") for item in remaining):
            return jsonify({"error": "Debe permanecer al menos un administrador activo"}), 400
        save_users(remaining)
        if user.get("role") == "doctor":
            password_requests = load_password_requests()
            has_updates = False
            for password_request in password_requests:
                if password_request.get("username") == username and password_request.get("status") == "pending":
                    password_request["status"] = "rejected"
                    password_request["reviewed_at"] = int(time.time())
                    password_request["reviewed_by"] = g.current_user["username"]
                    password_request["resolution_note"] = "La cuenta del doctor fue eliminada."
                    has_updates = True
            if has_updates:
                save_password_requests(password_requests)
    return jsonify({"status": "deleted", "username": username}), 200

# ---------- helpers ----------
def decrypt_metadata_and_image(rec_id: str):
    meta_path = f"{STORAGE_DIR}/{rec_id}.json"
    img_path  = f"{STORAGE_DIR}/{rec_id}.enc"
    if not os.path.exists(meta_path) or not os.path.exists(img_path):
        return None
    try:
        with open(meta_path, encoding="utf-8") as f:
            record = json.load(f)
        shared_key = record["shared_key"]
        meta_enc_bits = base64.b64decode(record["metadata_enc"]).decode()
        meta_bin = ''.join(str(int(b) ^ int(k)) for b, k in zip(meta_enc_bits, shared_key))
        meta_json = ''.join(chr(int(meta_bin[i:i+8], 2)) for i in range(0, len(meta_bin), 8))
        metadata = json.loads(meta_json)

        with open(img_path, encoding="utf-8") as f:
            enc_b64 = f.read()
        enc_bytes = base64.b64decode(enc_b64)
        iv = enc_bytes[:16]; encrypted_img = enc_bytes[16:]
        trimmed = shared_key[:128]
        key_aes = int(trimmed, 2).to_bytes(16, 'big')
        cipher = AES.new(key_aes, AES.MODE_CBC, iv)
        decrypted_img = unpad(cipher.decrypt(encrypted_img), AES.block_size)
        decrypted_b64 = base64.b64encode(decrypted_img).decode()
        return {"id": rec_id, "metadata": metadata, "image_base64": decrypted_b64}
    except Exception:
        return None

# ---------- API CRUD ----------
@app.route("/api/upload_record", methods=["POST"])
@login_required
def upload_record():
    paciente     = request.form.get("paciente")
    doctor       = g.current_user["display_name"] if g.current_user["role"] == "doctor" else request.form.get("doctor")
    fecha        = request.form.get("fecha")          # YYYY-MM-DD
    diagnostico  = request.form.get("diagnostico")
    cedula       = request.form.get("cedula")
    file         = request.files.get("imagen")

    if not all([paciente, doctor, fecha, diagnostico, cedula, file]):
        return jsonify({"error": "Faltan datos: paciente, doctor, fecha, diagnostico, cedula, imagen"}), 400

    try:
        datetime.fromisoformat(fecha)
    except Exception:
        return jsonify({"error": "Fecha inválida. Use YYYY-MM-DD"}), 400

    if not validar_cedula_ec(cedula):
        return jsonify({"error": "Cédula inválida (Ecuador, 10 dígitos)"}), 400

    metadata = {
        "paciente": paciente,
        "doctor": doctor,
        "fecha": fecha,
        "diagnostico": diagnostico,
        "cedula": cedula
    }
    metadata_bin = json_to_binary(metadata)

    # Clave compartida simulada (BB84 demo)
    num_bits = 256
    bits_alice  = np.random.randint(2, size=num_bits)
    bases_alice = np.random.randint(2, size=num_bits)
    bases_bob   = np.random.randint(2, size=num_bits)
    measured_bits = [
        bits_alice[i] if bases_alice[i] == bases_bob[i] else np.random.randint(2)
        for i in range(num_bits)
    ]
    shared_key = ''.join(str(measured_bits[i]) for i in range(num_bits) if bases_alice[i] == bases_bob[i])
    if not shared_key:
        return jsonify({"error": "No se pudo derivar clave"}), 500

    if len(shared_key) < len(metadata_bin):
        reps = len(metadata_bin) // len(shared_key) + 1
        shared_key = (shared_key * reps)[:len(metadata_bin)]

    metadata_enc_bits = xor_encrypt(metadata_bin, shared_key)
    metadata_enc_b64  = base64.b64encode(metadata_enc_bits.encode()).decode()

    trimmed_key = shared_key[:128]
    key_aes = int(trimmed_key, 2).to_bytes(16, 'big')
    cipher = AES.new(key_aes, AES.MODE_CBC)
    iv = cipher.iv

    img_bytes = file.read()
    encrypted_img = cipher.encrypt(pad(img_bytes, AES.block_size))
    enc_b64 = base64.b64encode(iv + encrypted_img).decode()

    rec_id = f"{int(time.time())}"
    try:
        with open(f"{STORAGE_DIR}/{rec_id}.enc", "w", encoding="utf-8") as f:
            f.write(enc_b64)
        with open(f"{STORAGE_DIR}/{rec_id}.json", "w", encoding="utf-8") as f:
            json.dump({
                "metadata_enc": metadata_enc_b64,
                "shared_key": shared_key,  # DEMO: no guardar en prod
                "hash": hashlib.sha256(img_bytes).hexdigest()
            }, f, ensure_ascii=False)
    except Exception as e:
        return jsonify({"error": f"No se pudo guardar: {e}"}), 500

    return jsonify({"id": rec_id}), 200

@app.route("/api/records", methods=["GET"])
@login_required
def list_records():
    try:
        items = []
        for filename in os.listdir(STORAGE_DIR):
            if filename.endswith(".json"):
                items.append({"id": filename.split(".")[0]})
        items.sort(key=lambda x: x["id"], reverse=True)
        return jsonify(items), 200
    except Exception as e:
        return jsonify({"error": f"Listado falló: {e}"}), 500

@app.route("/api/decrypt_record/<rec_id>", methods=["GET"])
@login_required
def decrypt_record(rec_id: str):
    data = decrypt_metadata_and_image(rec_id)
    if data is None:
        return jsonify({"error": "not found or corrupt"}), 404
    return jsonify({"metadata": data["metadata"], "image_base64": data["image_base64"]}), 200

# ---------- API de Búsqueda (server-side) ----------
@app.route("/api/search", methods=["GET"])
@login_required
def search_records():
    filter_type = (request.args.get("type") or "cedula").lower()
    q = (request.args.get("q") or "").strip().lower()
    try:
        limit = int(request.args.get("limit") or 50)
    except Exception:
        limit = 50
    limit = max(1, min(limit, 500))
    if filter_type not in ("cedula", "paciente", "doctor"):
        return jsonify({"error": "type inválido"}), 400
    if not q:
        return jsonify([]), 200

    results = []
    ids = sorted([f.split(".")[0] for f in os.listdir(STORAGE_DIR) if f.endswith(".json")], reverse=True)
    for rec_id in ids:
        data = decrypt_metadata_and_image(rec_id)
        if not data: continue
        meta = data["metadata"]
        if filter_type == "cedula":
            ok = q in str(meta.get("cedula", "")).lower()
        elif filter_type == "paciente":
            ok = q in str(meta.get("paciente", "")).lower()
        else:
            ok = q in str(meta.get("doctor", "")).lower()
        if ok:
            results.append({"id": rec_id, "metadata": meta, "image_base64": data["image_base64"]})
            if len(results) >= limit: break
    return jsonify(results), 200

# ---------- Eliminación (siempre permitida en modo demo) ----------
@app.route("/api/record/<rec_id>", methods=["DELETE"])
@login_required
def delete_record(rec_id: str):
    hard = request.args.get("hard") in ("1", "true", "yes")
    if hard and g.current_user.get("role") != "admin":
        return jsonify({"error": "La eliminación definitiva requiere una cuenta de administrador"}), 403
    meta_path = f"{STORAGE_DIR}/{rec_id}.json"
    img_path  = f"{STORAGE_DIR}/{rec_id}.enc"

    if not os.path.exists(meta_path) and not os.path.exists(img_path):
        return jsonify({"error": "not found"}), 404

    try:
        if hard:
            if os.path.exists(meta_path): os.remove(meta_path)
            if os.path.exists(img_path):  os.remove(img_path)
        else:
            ts = int(time.time())
            if os.path.exists(meta_path):
                shutil.move(meta_path, f"{TRASH_DIR}/{rec_id}-{ts}.json")
            if os.path.exists(img_path):
                shutil.move(img_path, f"{TRASH_DIR}/{rec_id}-{ts}.enc")
    except Exception as e:
        return jsonify({"error": f"delete failed: {e}"}), 500

    return jsonify({"status": "deleted", "id": rec_id, "hard": hard}), 200

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
