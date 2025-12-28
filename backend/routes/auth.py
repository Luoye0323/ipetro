from flask import Blueprint, request, jsonify
from services.firebase_service import create_user, verify_token
from services.drive_service import give_user_template_folder_access
import os

auth_bp = Blueprint("auth", __name__)

GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET")
APP_JWT_SECRET = os.environ.get("APP_JWT_SECRET")
FRONTEND_URL = os.environ.get("FRONTEND_URL")
BACKEND_URL = os.environ.get("BACKEND_URL")

# --------------------- REGISTER ---------------------
@auth_bp.route("/register", methods=["POST"])
def register():

    user_info  = verify_token()
    if not user_info :
        return jsonify({"error": "Unauthorized"}), 401
    
    data = request.json
    name = data.get("name")
    email = data.get("email")
    password = data.get("password")
    phone = data.get("phone")
    gender = data.get("gender")
    position = data.get("position")

    # 1️⃣ Validate
    if not all([name, email, password, phone, gender, position]):
        return jsonify({"error": "All fields are required"}), 400

    # 2️⃣ Create Firebase user + Firestore profile
    success, msg = create_user({
        "name": name,
        "email": email,
        "password": password,
        "phone": phone,
        "gender": gender,
        "position": position
    })

    if not success:
        return jsonify({"error": msg}), 400

    # 3️⃣ Assign Google Drive permission
    if position == "rbi_lead":
        try:
            perm_success, perm_msg = give_user_template_folder_access(email)
        except Exception as e:
            perm_success = False
            perm_msg = str(e)

    # 4️⃣ Response
    if perm_success:
        return jsonify({"message": "Registration successful and folder access granted"}), 200
    else:
        return jsonify({
            "message": "Registration successful, but folder access failed",
            "warning": perm_msg,
            "action": "Please contact admin to manually assign access"
        }), 200

