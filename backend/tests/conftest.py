import os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["LLM_PROVIDER"] = "rules"
os.environ["STORAGE"] = "local"
os.environ["EXPORT_DIR"] = tempfile.mkdtemp()
