"""Create a clean source archive, excluding local data and installed packages."""
from pathlib import Path
from os import walk
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
target = root/'outputs'/'OrderLens-source.zip'
exclude = {'.git','.venv','node_modules','dist','work','outputs','data','__pycache__','.pytest_cache'}
target.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(target,'w',ZIP_DEFLATED) as archive:
    for directory, children, files in walk(root):
        children[:] = sorted(name for name in children if name not in exclude)
        for name in sorted(files):
            path = Path(directory) / name
            if name == '.env' or (name.startswith('.env.') and name != '.env.example'):
                continue
            if path.suffix in {'.db','.sqlite','.sqlite3','.db-journal','.db-shm','.db-wal','.pyc','.tsbuildinfo'}:
                continue
            archive.write(path, 'orderlens/' + path.relative_to(root).as_posix())
print(target)
