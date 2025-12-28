from flask import Blueprint, request, jsonify
from services.sheet_service import format_rows_with_pdf, get_rows_by_equipment
from services.firebase_service import verify_token, update_pdf_metadata, get_pdf_metadata
from services.drive_service import get_drive_service
from services.extraction_service import extract_data_from_pdf
import traceback

extraction_bp = Blueprint("extraction", __name__)


def download_pdf_from_drive(file_id):
    """Download PDF file from Google Drive"""
    try:
        drive_service = get_drive_service()
        
        # Download file content
        request = drive_service.files().get_media(fileId=file_id)
        
        # Get file as bytes
        file_bytes = request.execute()
        
        return {
            "success": True,
            "bytes": file_bytes
        }
    
    except Exception as e:
        print(f"Error downloading PDF from Drive:")
        traceback.print_exc()
        return {
            "success": False,
            "message": str(e)
        }

# -------------------- EXTRACT SINGLE PDF --------------------
@extraction_bp.route("/extract_pdf/<task_id>/<file_id>", methods=["POST"])
def extract_single_pdf_route(task_id, file_id):
    """
    Extract a single PDF, merge with Google Sheet rows, and store merged data.
    Request body: { "sheet_id": "1cftK61Y..." }
    """
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    try:
        # ✅ Get sheet_id from request body
        data = request.get_json() or {}
        sheet_id = data.get("sheet_id")
        
        if not sheet_id:
            return jsonify({"message": "sheet_id is required in request body"}), 400

        # Get PDF metadata
        pdf_metadata = get_pdf_metadata(task_id, file_id)
        if not pdf_metadata:
            return jsonify({"message": "PDF not found"}), 404

        file_name = pdf_metadata.get("fileName", "")
        equipment_no = get_equipment_no_from_filename(file_name)
        if not equipment_no:
            return jsonify({"message": "equipment_no not found in PDF data"}), 400

        # ✅ Use sheet_id from request
        sheet_rows = get_rows_by_equipment(sheet_id, equipment_no)
        if not sheet_rows:
            return jsonify({"message": f"No sheet data found for equipment '{equipment_no}'"}), 404

        # Extract parts list
        parts_needed = []
        has_tube_or_channel = False
        for row in sheet_rows:
            part = row.get("PARTS", "").strip()
            if part and part not in parts_needed:
                parts_needed.append(part)
                if "tube" in part.lower() or "channel" in part.lower():
                    has_tube_or_channel = True

        # Download PDF from Drive
        download_result = download_pdf_from_drive(file_id)
        if not download_result["success"]:
            return jsonify({"message": f"Failed to download PDF: {download_result['message']}"}), 500

        # Extract data with customized prompt
        extraction_result = extract_data_from_pdf(
            download_result["bytes"], 
            use_preprocessing=True,
            parts_list=parts_needed,
            has_shell_tube=has_tube_or_channel
        )
        
        if not extraction_result["success"]:
            return jsonify({"message": "Extraction failed", "error": extraction_result.get("message")}), 500

        pdf_data = extraction_result["data"]

        # Merge with Google Sheet
        merged_data = format_rows_with_pdf(sheet_rows, pdf_data)

        # Store in Firestore
        update_pdf_metadata(task_id, file_id, {
            "status": "extracted",
            "extractedData": merged_data
        })

        return jsonify({
            "message": "Extraction and merge successful",
            "fileId": file_id,
            "fileName": pdf_metadata.get("fileName"),
            "extractedData": merged_data
        }), 200

    except Exception as e:
        print(f"Error in extract_single_pdf_and_merge: {str(e)}")
        traceback.print_exc()
        return jsonify({"message": f"Server error: {str(e)}"}), 500



# -------------------- EXTRACT MULTIPLE PDFs --------------------
@extraction_bp.route("/extract_multiple/<task_id>", methods=["POST"])
def extract_multiple_pdfs_route(task_id):
    """
    Extract multiple PDFs, merge with Google Sheet rows, and store merged data.
    Request body: { "file_ids": ["file_id1", "file_id2", ...], "sheet_id": "1cftK61Y..." }
    """
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    try:
        data = request.get_json() or {}
        file_ids = data.get("file_ids", [])
        sheet_id = data.get("sheet_id")  # ✅ Get sheet_id from request
        
        if not file_ids:
            return jsonify({"message": "No file IDs provided"}), 400
        
        if not sheet_id:
            return jsonify({"message": "sheet_id is required in request body"}), 400

        results_summary = []
        successful_count = 0

        for file_id in file_ids:
            pdf_metadata = get_pdf_metadata(task_id, file_id)
            if not pdf_metadata:
                results_summary.append({
                    "file_id": file_id,
                    "file_name": "",
                    "extraction_result": {
                        "success": False,
                        "message": "PDF not found in database"
                    }
                })
                continue

            # Download PDF
            download_result = download_pdf_from_drive(file_id)
            if not download_result.get("success"):
                results_summary.append({
                    "file_id": file_id,
                    "file_name": pdf_metadata.get("fileName", ""),
                    "extraction_result": {
                        "success": False,
                        "message": f"Failed to download PDF: {download_result.get('message')}"
                    }
                })
                continue

            # Get equipment_no from file name
            file_name = pdf_metadata.get("fileName", "")
            equipment_no = get_equipment_no_from_filename(file_name)

            # ✅ Use sheet_id from request
            sheet_rows = get_rows_by_equipment(sheet_id, equipment_no)
            if not sheet_rows:
                results_summary.append({
                    "file_id": file_id,
                    "file_name": pdf_metadata.get("fileName", ""),
                    "extraction_result": {
                        "success": False,
                        "message": f"No sheet data found for equipment '{equipment_no}'"
                    }
                })
                continue

            # Extract parts list
            parts_needed = []
            has_tube_or_channel = False
            for row in sheet_rows:
                part = row.get("PARTS", "").strip()
                if part and part not in parts_needed:
                    parts_needed.append(part)
                    if "tube" in part.lower() or "channel" in part.lower():
                        has_tube_or_channel = True

            # Extract data with customized prompt
            extraction_result = extract_data_from_pdf(
                download_result["bytes"], 
                use_preprocessing=True,
                parts_list=parts_needed,
                has_shell_tube=has_tube_or_channel
            )
            
            if not extraction_result or not extraction_result.get("success"):
                results_summary.append({
                    "file_id": file_id,
                    "file_name": pdf_metadata.get("fileName", ""),
                    "extraction_result": {
                        "success": False,
                        "message": extraction_result.get("message", "Extraction failed")
                    }
                })
                continue

            pdf_data = extraction_result.get("data", {})

            # Merge PDF data with sheet rows
            merged_data = format_rows_with_pdf(sheet_rows, pdf_data)

            # Store merged data in Firestore
            update_pdf_metadata(task_id, file_id, {
                "status": "extracted",
                "extractedData": merged_data
            })

            results_summary.append({
                "file_id": file_id,
                "file_name": pdf_metadata.get("fileName", ""),
                "extraction_result": {
                    "success": True,
                    "data": merged_data
                }
            })
            successful_count += 1

        return jsonify({
            "message": f"Extraction and merge completed for {successful_count}/{len(file_ids)} PDFs",
            "results": results_summary,
            "summary": {
                "total": len(file_ids),
                "successful": successful_count,
                "failed": len(file_ids) - successful_count
            }
        }), 200

    except Exception as e:
        print(f"Error in extract_multiple_pdfs_route: {str(e)}")
        traceback.print_exc()
        return jsonify({"message": f"Server error: {str(e)}"}), 500

# -------------------- GET EXTRACTION RESULT --------------------
@extraction_bp.route("/get_extraction/<task_id>/<file_id>", methods=["GET"])
def get_extraction_result(task_id, file_id):
    """
    Get extraction result for a specific PDF.
    """
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    try:
        # Get PDF metadata from Firestore
        pdf_metadata = get_pdf_metadata(task_id, file_id)
        
        if not pdf_metadata:
            return jsonify({"message": "PDF not found"}), 404

        extracted_data = pdf_metadata.get("extractedData")
        
        if not extracted_data:
            return jsonify({
                "message": "No extraction data available",
                "status": pdf_metadata.get("status", "pending")
            }), 200

        return jsonify({
            "fileId": file_id,
            "fileName": pdf_metadata.get("fileName"),
            "status": pdf_metadata.get("status"),
            "extractedData": extracted_data,
            "updatedAt": pdf_metadata.get("updatedAt")
        }), 200

    except Exception as e:
        print(f"Error in get_extraction_result:")
        traceback.print_exc()
        return jsonify({"message": f"Server error: {str(e)}"}), 500
    
def get_equipment_no_from_filename(filename: str) -> str:
    """
    Extract equipment_no from PDF file name.
    - Remove extension
    - Take last 5 characters
    """
    if not filename:
        return ""
    name_without_ext = filename.rsplit(".", 1)[0]
    return name_without_ext[-5:]

@extraction_bp.route("/extract_pdfs/<task_id>/<file_id>", methods=["POST"])
def extract_pdf_only(task_id: str, file_id: str) -> dict:
    """
    Extract a single PDF, merge with Google Sheet rows, and store merged data.
    Request body: { "sheet_id": "1cftK61Y..." }
    """
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    try:
        # ✅ Get sheet_id from request body
        data = request.get_json() or {}
        sheet_id = data.get("sheet_id")
        
        if not sheet_id:
            return jsonify({"message": "sheet_id is required in request body"}), 400

        # Get PDF metadata
        pdf_metadata = get_pdf_metadata(task_id, file_id)
        if not pdf_metadata:
            return jsonify({"message": "PDF not found"}), 404

        file_name = pdf_metadata.get("fileName", "")
        equipment_no = get_equipment_no_from_filename(file_name)
        if not equipment_no:
            return jsonify({"message": "equipment_no not found in PDF data"}), 400

        # ✅ Use sheet_id from request
        sheet_rows = get_rows_by_equipment(sheet_id, equipment_no)
        if not sheet_rows:
            return jsonify({"message": f"No sheet data found for equipment '{equipment_no}'"}), 404

        # Extract parts list
        parts_needed = []
        has_tube_or_channel = False
        for row in sheet_rows:
            part = row.get("PARTS", "").strip()
            if part and part not in parts_needed:
                parts_needed.append(part)
                if "tube" in part.lower() or "channel" in part.lower():
                    has_tube_or_channel = True

        # Download PDF from Drive
        download_result = download_pdf_from_drive(file_id)
        if not download_result["success"]:
            return jsonify({"message": f"Failed to download PDF: {download_result['message']}"}), 500

        # Extract data with customized prompt
        extraction_result = extract_data_from_pdf(
            download_result["bytes"], 
            use_preprocessing=True,
            parts_list=parts_needed,
            has_shell_tube=has_tube_or_channel
        )
        
        if not extraction_result["success"]:
            return jsonify({"message": "Extraction failed", "error": extraction_result.get("message")}), 500

        pdf_data = extraction_result["data"]

        # Store in Firestore
        update_pdf_metadata(task_id, file_id, {
            "status": "extracted",
            "extractedData": pdf_data
        })

        return jsonify({
            "message": "Extraction and merge successful",
            "fileId": file_id,
            "fileName": pdf_metadata.get("fileName"),
            "extractedData": pdf_data
        }), 200

    except Exception as e:
        print(f"Error in extract_single_pdf_and_merge: {str(e)}")
        traceback.print_exc()
        return jsonify({"message": f"Server error: {str(e)}"}), 500

@extraction_bp.route("/insert_to_sheet/<task_id>", methods=["POST"])
def insert_to_sheet_route(task_id):
    """Insert extracted data back to Google Sheet."""
    user_info = verify_token()
    if not user_info:
        return jsonify({"error": "Unauthorized"}), 401

    try:
        data = request.get_json() or {}
        file_ids = data.get("file_ids", [])
        sheet_id = data.get("sheet_id")
        
        if not file_ids or not sheet_id:
            return jsonify({"message": "file_ids and sheet_id required"}), 400

        # Collect all merged data
        all_merged_data = []
        for file_id in file_ids:
            pdf_metadata = get_pdf_metadata(task_id, file_id)
            if pdf_metadata and pdf_metadata.get("extractedData"):
                all_merged_data.extend(pdf_metadata["extractedData"])
        
        if not all_merged_data:
            return jsonify({"message": "No extracted data found"}), 400
        
        # Import functions
        from services.sheet_service import prepare_sheet_update_data, execute_sheet_batch_update
        
        # Prepare data
        prep_result = prepare_sheet_update_data(sheet_id, all_merged_data)
        
        if not prep_result["success"]:
            return jsonify({"message": prep_result["message"]}), 500
        
        # Execute insert to Google Sheets
        exec_result = execute_sheet_batch_update(sheet_id, prep_result["batch_data"])
        
        if exec_result["success"]:
            # ✅ UPDATE FIRESTORE STATUS FOR EACH PDF
            print(f"Updating status to 'completed' for {len(file_ids)} PDFs...")
            
            for file_id in file_ids:
                try:
                    # This actually updates Firestore
                    update_pdf_metadata(task_id, file_id, {
                        "status": "completed"
                    })
                    print(f"✓ Updated status for {file_id}")
                except Exception as e:
                    print(f"✗ Failed to update status for {file_id}: {e}")
                    # Continue with other files even if one fails
            
            return jsonify({
                "message": f"Updated {prep_result['rows_to_update']} rows",
                "rows_updated": prep_result["rows_to_update"],
                "cells_updated": exec_result.get("updated_cells", 0)
            }), 200
        else:
            return jsonify({"message": exec_result["message"]}), 500

    except Exception as e:
        traceback.print_exc()
        return jsonify({"message": f"Server error: {str(e)}"}), 500
