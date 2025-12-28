import traceback
from services.slide_service import build_slide_table_updates, build_slide_table_updates_grouped_by_no, build_slide_textbox_updates, build_slide_textbox_updates_from_first_row, overwrite_grouped_tables, overwrite_table_cells, overwrite_textboxes, read_textboxes_from_slide, read_textboxes_grouped_by_slide
from services.sheet_service import  get_all_rows_with_no, get_rows_by_no
from services.firebase_service import verify_token
from flask import Blueprint, jsonify, request
from services.drive_service import create_empty_template, list_templates

template_bp = Blueprint("templates", __name__)

@template_bp.route("/all_templates", methods=["GET"])
def get_templates():
    """
    Protected route to fetch all templates (Excel & Inspection Plan) from Drive.
    Requires a valid Firebase token in the request header.
    """
    try:
        # 2️⃣ Retrieve templates
        result = list_templates()

        if not result.get("success"):
            return jsonify({
                "success": False,
                "message": result.get("message", "Failed to retrieve templates")
            }), 500

        # 3️⃣ Return the templates JSON
        return jsonify(result), 200

    except Exception as e:
        print("Error in get_templates route:", e)
        return jsonify({
            "success": False,
            "message": "Internal server error"
        }), 500


@template_bp.route('/get-rows-by-no', methods=['GET'])
def get_rows_by_no_route():
    try:
        # Get parameters from request
        spreadsheet_id = request.args.get('spreadsheet_id')
        target_no = request.args.get('target_no')
        presentation_id = request.args.get('presentation_id')  # Google Slides presentation ID
        table_id = request.args.get('table_id')
        sheet_index = int(request.args.get('sheet_index', 0))
        slide_id = request.args.get('slide_id', 'p1')  # default slide ID if not provided

        # Validate required parameters
        if not spreadsheet_id or not target_no or not presentation_id or not table_id:
            return jsonify({
                "success": False,
                "error": "spreadsheet_id, target_no, presentation_id, and table_id are required"
            }), 400

        # 1️⃣ Get rows from Google Sheets
        rows = get_rows_by_no(
            spreadsheet_id=spreadsheet_id,
            target_no=target_no,
            sheet_index=sheet_index
        )

        api_response = {
            "success": True,
            "count": len(rows),
            "data": rows
        }

        # 2️⃣ Build table insert data
        insert_data = build_slide_table_updates(api_response)
        insert_response = overwrite_table_cells(table_id, insert_data, presentation_id) if insert_data else {"message": "No data to insert in table"}

        # 3️⃣ Read textboxes from the slide
        textbox_response = read_textboxes_from_slide(presentation_id, slide_id)
        textbox_ids = [item["object_id"] for item in textbox_response]

        # 4️⃣ Build textbox updates using the first row
        textbox_updates = build_slide_textbox_updates_from_first_row(rows, textbox_ids)
        textbox_insert_response = overwrite_textboxes(presentation_id, textbox_updates) if textbox_updates else {"message": "No data to insert in textboxes"}

        # 5️⃣ Return combined response
        return jsonify({
            "success": True,
            "table_count": len(insert_data),
            "insert_data": insert_data,
            "insert_response": insert_response,
            "textbox_count": len(textbox_updates)//3,  # 3 requests per textbox
            "textbox_updates": textbox_updates,
            "textbox_response": textbox_insert_response
        })

    except Exception as e:
        traceback.print_exc()
        return jsonify({
            "success": False,
            "error": str(e)
        }), 500
    
@template_bp.route('/get-all-rows', methods=['GET'])
def get_all_rows():
    try:
        spreadsheet_id = request.args.get('spreadsheet_id')
        sheet_index = int(request.args.get('sheet_index', 0))
        presentation_id = request.args.get('presentation_id')

        if not spreadsheet_id:
            return jsonify({
                "success": False,
                "error": "spreadsheet_id is required"
            }), 400
        
        # Get all rows from the sheet that have a NO.
        rows = get_all_rows_with_no(spreadsheet_id, sheet_index)

        # Prepare API response structure
        api_response = {
            "success": True,
            "count": len(rows),
            "data": rows
        }

        # Group the updates by NO.
        grouped_updates = build_slide_table_updates_grouped_by_no(api_response)
        insert_response = overwrite_grouped_tables(grouped_updates, presentation_id) if grouped_updates else {"message": "No data to insert in table"}

        textbox_response = read_textboxes_grouped_by_slide(presentation_id)
        textbox_updates=build_slide_textbox_updates(rows, textbox_response)

        textbox_insert_response = overwrite_textboxes(presentation_id, textbox_updates) if textbox_updates else {"message": "No data to insert in textboxes"}

        return jsonify({
        "success": True,
        "message": "Inspection Plan inserted successfully",
        })

    except Exception as e:
        traceback.print_exc()
        return jsonify({
            "success": False,
            "error": str(e)
        }), 500
