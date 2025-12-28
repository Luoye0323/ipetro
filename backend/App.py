from dotenv import load_dotenv
load_dotenv()  # Load environment variables from .env file

from flask import Flask
from flask_cors import CORS
from routes.auth import auth_bp
from routes.task import task_bp
from routes.users import users_bp
from routes.template import template_bp
from routes.extraction import extraction_bp

app = Flask(__name__)

# Allow React frontend with credentials
CORS(app, supports_credentials=True, resources={
    r"/*": {"origins": "http://localhost:3000"}
})

# Register Blueprints
app.register_blueprint(auth_bp)
app.register_blueprint(task_bp)
app.register_blueprint(users_bp)
app.register_blueprint(template_bp)
app.register_blueprint(extraction_bp)

@app.route("/")
def home():
    return "Flask server running!"

@app.route("/health")
def health():
    return {"status": "healthy"}, 200

if __name__ == "__main__":
    app.run(debug=True, port=5000)