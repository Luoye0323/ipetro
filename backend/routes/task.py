from flask import Blueprint, request, jsonify
from services.firebase_service import list_user_tasks, save_task_to_firestore, verify_token, save_pdf_metadata, list_task_pdfs, update_pdf_metadata, delete_pdf_metadata
from services.drive_service import copy_google_sheet, copy_google_slide, create_task_in_folder, upload_pdf_to_task_folder, list_pdfs_in_task_folder, delete_pdf_from_drive
from services.sheet_service import extract_yellow_headers, format_rows_with_pdf, get_rows_by_equipment

task_bp = Blueprint("task", __name__)

# -------------------- CREATE TASK --------------------
@task_bp.route("/create_task", methods=["POST"])
def create_task_route():

    user_info  = verify_token()
    if not user_info :
        return jsonify({"error": "Unauthorized"}), 401

    data = request.get_json()
    created_by = user_info["email"]
    task_name = data.get("taskName")
    start_date = data.get("startDate")
    due_date = data.get("dueDate")
    members = data.get("members", [])
    sheet_template_id = data.get("sheetTemplateId")
    slide_template_id = data.get("slideTemplateId")
    status = "In Progress"

    if not task_name or task_name.strip() == "":
        return jsonify({"message": "Task name cannot be empty"}), 400

    if not sheet_template_id:
        return jsonify({"message": "Sheet template ID is required"}), 400

    if not slide_template_id:
        return jsonify({"message": "Slide template ID is required"}), 400

    # 1️⃣ Create Drive folder (taskId)
    folder_result = create_task_in_folder(task_name.strip())

    if not folder_result["success"]:
        if "already exists" in folder_result["message"].lower():
            return jsonify({"message": folder_result["message"]}), 409
        return jsonify({"message": folder_result["message"]}), 500

    folder_id = folder_result["folder_id"]

    # 2️⃣ Copy Sheet
    sheet = copy_google_sheet(task_name, folder_id, sheet_template_id)
    if not sheet["success"]:
        return jsonify({"message": "Folder created, but failed to create sheet"}), 500

    # 3️⃣ Copy Slide
    slide = copy_google_slide(task_name, folder_id, slide_template_id)
    if not slide["success"]:
        return jsonify({"message": "Folder created, but failed to create slide"}), 500

    # 4️⃣ Save to Firestore
    firestore_result = save_task_to_firestore(
        created_by=created_by,
        folder_id=folder_id,
        task_name=task_name,
        sheet_data=sheet,
        slide_data=slide,
        members=members,
        start_date=start_date,
        due_date=due_date,
        status=status
    )

    if not firestore_result["success"]:
        return jsonify({"message": "Failed to save task metadata"}), 500

    # 5️⃣ Return FULL task object
    return jsonify({
        "message": "Task created successfully",
        "task": {
            "taskId": folder_id,
            "taskName": task_name,
            "folderId": folder_id,
            "createdBy": created_by,
            "sheet": {
                "id": sheet["sheet_id"],
                "name": sheet["sheet_name"],
                "url": f"https://docs.google.com/spreadsheets/d/{sheet['sheet_id']}"
            },
            "slide": {
                "id": slide["slide_id"],
                "name": slide["slide_name"],
                "url": f"https://docs.google.com/presentation/d/{slide['slide_id']}"
            },
            "members": members,
            "startDate": start_date,
            "dueDate": due_date,
            "status": status
        }
    }), 201


# -------------------- GET USER TASKS --------------------
@task_bp.route("/my_tasks", methods=["GET"])
def get_my_tasks():
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    user_email = user_info["email"]

    tasks_result = list_user_tasks(user_email)
    if not tasks_result["success"]:
        return jsonify({"message": "Failed to retrieve tasks"}), 500

    return jsonify({"tasks": tasks_result["tasks"]}), 200


# -------------------- UPLOAD PDF --------------------
@task_bp.route("/upload_pdf/<task_id>", methods=["POST"])
def upload_pdf_route(task_id):
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    # Check if file is present
    if 'file' not in request.files:
        return jsonify({"message": "No file provided"}), 400

    file = request.files['file']
    
    if file.filename == '':
        return jsonify({"message": "No file selected"}), 400

    if not file.filename.lower().endswith('.pdf'):
        return jsonify({"message": "Only PDF files are allowed"}), 400

    # 1️⃣ Upload to Google Drive
    result = upload_pdf_to_task_folder(task_id, file, file.filename)

    if not result["success"]:
        # Check if it's a duplicate error
        if result.get("error_code") == "DUPLICATE_FILE":
            return jsonify({"message": result["message"]}), 409
        return jsonify({"message": result["message"]}), 500

    # 2️⃣ Save metadata to Firestore
    pdf_metadata = {
        "fileId": result["file_id"],
        "fileName": result["file_name"],
        "url": result["url"],
        "thumbnail": result.get("thumbnail"),
        "uploadedBy": user_info["email"],
        "status": "pending",
        "extractedData": []
    }

    firestore_result = save_pdf_metadata(task_id, pdf_metadata)
    
    if not firestore_result["success"]:
        print(f"Warning: Failed to save PDF metadata to Firestore: {firestore_result.get('message')}")
        # Don't fail the upload, just log the warning

    return jsonify({
        "message": "PDF uploaded successfully",
        "pdf": {
            "fileId": result["file_id"],
            "fileName": result["file_name"],
            "url": result["url"],
            "thumbnail": result.get("thumbnail"),
            "createdAt": result.get("created_at"),
            "status": "pending",
            "extractedData": []
        }
    }), 201


# -------------------- LIST PDFs --------------------
@task_bp.route("/list_pdfs/<task_id>", methods=["GET"])
def list_pdfs_route(task_id):
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    # Get PDFs from Firestore (includes metadata like extractedData, status)
    result = list_task_pdfs(task_id)

    if not result["success"]:
        return jsonify({"message": result["message"]}), 500

    return jsonify({
        "pdfs": result["pdfs"],
        "count": len(result["pdfs"])
    }), 200


# -------------------- UPDATE PDF METADATA --------------------
@task_bp.route("/update_pdf/<task_id>/<file_id>", methods=["PATCH"])
def update_pdf_route(task_id, file_id):
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    data = request.get_json()
    
    # Allow updating: status, extractedData
    allowed_fields = ["status", "extractedData"]
    updates = {k: v for k, v in data.items() if k in allowed_fields}

    if not updates:
        return jsonify({"message": "No valid fields to update"}), 400

    result = update_pdf_metadata(task_id, file_id, updates)

    if not result["success"]:
        return jsonify({"message": result["message"]}), 500

    return jsonify({"message": "PDF metadata updated successfully"}), 200


# -------------------- DELETE PDF --------------------
@task_bp.route("/delete_pdf/<task_id>/<file_id>", methods=["DELETE"])
def delete_pdf_route(task_id, file_id):
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    # 1️⃣ Delete from Google Drive
    drive_result = delete_pdf_from_drive(file_id)
    
    if not drive_result["success"]:
        return jsonify({"message": f"Failed to delete from Google Drive: {drive_result['message']}"}), 500

    # 2️⃣ Delete metadata from Firestore
    firestore_result = delete_pdf_metadata(task_id, file_id)

    if not firestore_result["success"]:
        # File deleted from Drive but not from Firestore - log warning
        print(f"Warning: File deleted from Drive but failed to delete Firestore metadata: {firestore_result.get('message')}")
        return jsonify({"message": "PDF deleted from Google Drive but failed to delete metadata from database"}), 207

    return jsonify({"message": "PDF deleted successfully from both Google Drive and database"}), 200

@task_bp.route("/get_headers", methods=["GET"])
def get_headers_route():

    headers = extract_yellow_headers("1cftK61YjCxjY9S4gP6BylwTXXk9NtyqGs0Tt1gd-ZmE")

    if headers is None:
        return jsonify({"message": "Failed to extract headers"}), 500

    return jsonify({"headers": headers}), 200

@task_bp.route("/get_original_data", methods=["GET"])
def get_original_data_route():
    """
    Get original row data from the Google Sheet for a specific equipment number.
    Query param: ?equipment_no=V-001
    """
    equipment_no = request.args.get("equipment_no", "").strip()
    
    if not equipment_no:
        return jsonify({
            "success": False,
            "message": "Missing 'equipment_no' query parameter."
        }), 400

    # Call the service method to get rows
    rows = get_rows_by_equipment("1cftK61YjCxjY9S4gP6BylwTXXk9NtyqGs0Tt1gd-ZmE", equipment_no)

    if not rows:
        return jsonify({
            "success": False,
            "message": f"No data found for equipment number '{equipment_no}'."
        }), 404

    return jsonify({
        "success": True,
        "equipment_no": equipment_no,
        "row_count": len(rows),
        "rows": rows
    })

@task_bp.route("/merge_pdf_with_sheet", methods=["POST"])
def merge_pdf_with_sheet_route():
    """
    Merge extracted PDF data with original Google Sheet rows
    Body:
    {
        "equipment_no": "V-002",
        "pdfData": { ... extracted pdf json ... }
    }
    """

    data = request.get_json(silent=True) or {}

    equipment_no = data.get("equipment_no", "").strip()
    pdf_data = data.get("pdfData")

    if not equipment_no:
        return jsonify({
            "success": False,
            "message": "equipment_no is required"
        }), 400

    if not pdf_data:
        return jsonify({
            "success": False,
            "message": "pdfData is required"
        }), 400

    # 1️⃣ Get original rows from Google Sheet
    rows = get_rows_by_equipment(
        "1cftK61YjCxjY9S4gP6BylwTXXk9NtyqGs0Tt1gd-ZmE",
        equipment_no
    )

    if not rows:
        return jsonify({
            "success": False,
            "message": f"No sheet data found for equipment '{equipment_no}'"
        }), 404

    # 2️⃣ Merge & format
    formatted_rows = format_rows_with_pdf(
        rows,
        pdf_data
    )

    return jsonify({
        "success": True,
        "equipment_no": equipment_no,
        "row_count": len(formatted_rows),
        "rows": formatted_rows
    }), 200

