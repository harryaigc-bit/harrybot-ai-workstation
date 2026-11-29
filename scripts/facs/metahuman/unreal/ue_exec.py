"""Run a Python file inside the running Unreal Editor via PythonScriptPlugin remote execution.

Usage: python ue_exec.py <script.py> [--timeout SECONDS]
Prints the script's log output and result; exit code 1 if the remote command failed.
"""
import sys, time, argparse

sys.path.insert(0, r"D:\a\UE_5.8\Engine\Plugins\Experimental\PythonScriptPlugin\Content\Python")
import remote_execution as rx  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("script")
ap.add_argument("--timeout", type=float, default=600)
args = ap.parse_args()

cfg = rx.RemoteExecutionConfig()
cfg.multicast_group_endpoint = ("239.0.0.1", 6766)
cfg.multicast_bind_address = "127.0.0.1"
remote = rx.RemoteExecution(cfg)
remote.start()
try:
    deadline = time.time() + 15
    while not remote.remote_nodes and time.time() < deadline:
        time.sleep(0.25)
    if not remote.remote_nodes:
        print("NO_UNREAL_NODE: editor not reachable over remote execution")
        sys.exit(2)
    remote.open_command_connection(remote.remote_nodes[0]["node_id"])
    with open(args.script, "r", encoding="utf-8") as f:
        code = f.read()
    res = remote.run_command(code, unattended=True, exec_mode=rx.MODE_EXEC_FILE)
    for entry in res.get("output", []):
        print(f"[{entry['type']}] {entry['output']}".rstrip())
    if res.get("result") not in (None, "None", ""):
        print("RESULT:", res.get("result"))
    sys.exit(0 if res.get("success") else 1)
finally:
    remote.stop()
