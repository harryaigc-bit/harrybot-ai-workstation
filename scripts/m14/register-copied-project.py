"""Adds an ISOLATED COPY of an older project to a prepared test runtime (never touches the source).

usage: register-copied-project.py <source user-data copy> <target user-data> <target projects dir>

The source is itself a copy kept under .tmp (made earlier from the real application data; the real folder is
never read here). Every project of the source registry is copied, folder and all, into the target projects
directory and registered in the target registry with its new location. Prints one JSON line per project.
"""
import json
import os
import shutil
import sqlite3
import sys

source, target, projects_dir = sys.argv[1:4]
src_db = sqlite3.connect('file:' + os.path.join(source, 'registry', 'app-registry.db').replace(os.sep, '/') + '?mode=ro', uri=True)
src_db.row_factory = sqlite3.Row
dst_db = sqlite3.connect(os.path.join(target, 'registry', 'app-registry.db'))
columns = [row[1] for row in dst_db.execute('PRAGMA table_info(t_registered_project)')]
for row in src_db.execute('SELECT * FROM t_registered_project'):
    project_id = row['project_id']
    if dst_db.execute('SELECT 1 FROM t_registered_project WHERE project_id=?', (project_id,)).fetchone():
        continue
    folder = os.path.join(projects_dir, 'legacy-' + project_id)
    shutil.copytree(row['project_path'], folder)
    values = {key: row[key] for key in row.keys() if key in columns}
    values['project_path'] = folder
    names = ', '.join(values)
    marks = ', '.join('?' for _ in values)
    dst_db.execute(f'INSERT INTO t_registered_project ({names}) VALUES ({marks})', list(values.values()))
    p = sqlite3.connect('file:' + os.path.join(folder, 'project.db').replace(os.sep, '/') + '?mode=ro', uri=True)
    works = []
    for (blob,) in p.execute('SELECT production_json FROM t_portfolio_production WHERE project_id=?', (project_id,)):
        for work in json.loads(blob)['works']:
            title = p.execute('SELECT title FROM t_story WHERE id=?', (work['id'],)).fetchone()
            works.append({'workId': work['id'], 'kind': work['kind'], 'title': title[0] if title else None})
    print(json.dumps({'projectId': project_id, 'root': folder, 'works': works}, ensure_ascii=False))
dst_db.commit()
