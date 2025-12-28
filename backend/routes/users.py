from flask import Blueprint, jsonify
from services.firebase_service import get_profile, list_all_users, verify_token
import os

users_bp = Blueprint("users", __name__)

@users_bp.route("/me", methods=["GET"])
def get_current_user():
    user_info  = verify_token()
    if not user_info :
        return jsonify({"error": "Unauthorized"}), 401
    
    uid = user_info["uid"]

    # Fetch user profile from Firestore
    user_profile = get_profile(uid)
    if not user_profile:
        return jsonify({"error": "User profile not found"}), 404

    return jsonify(user_profile), 200

@users_bp.route("/all_by_position", methods=["GET"])
def get_all_users_by_position():
    """
    Return all users grouped by position.
    """
    user_info  = verify_token()
    if not user_info :
        return jsonify({"error": "Unauthorized"}), 401
    
    result = list_all_users()
    if not result["success"]:
        return jsonify({"error": result.get("message", "Failed to fetch users")}), 500

    users = result["users"]

    # Initialize groups
    grouped = {
        "rbi_lead": [],
        "rbi_engineer": [],
        "tech_assistant": []
    }

    for user in users:
        pos = user.get("position")
        if pos in grouped:
            grouped[pos].append(user)

    # Ensure all keys exist even if empty
    return jsonify(grouped), 200


@users_bp.route("/all_users", methods=["GET"])
def get_all_users():
    """
    Return all users grouped by position.
    """
    user_info  = verify_token()
    if not user_info :
        return jsonify({"error": "Unauthorized"}), 401
    
    result = list_all_users()
    if not result["success"]:
        return jsonify({"error": result.get("message", "Failed to fetch users")}), 500

    users = result["users"]

    # Ensure all keys exist even if empty
    return jsonify(users), 200

