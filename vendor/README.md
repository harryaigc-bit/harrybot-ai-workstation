# Pinned Director Core dependency

`hairuibo-director-core-v2.1.1.tgz` wraps the complete unchanged contents of the accepted Core2.1.1 ZIP under npm's `package/` root. This preserves every inventory-listed configuration, script, runtime and sealed nested knowledge asset; a reduced `npm pack` file set would fail the Core integrity gate.

Source commit, original ZIP SHA256, npm container SHA256 and public schema pins are recorded in [M09_CORE_DEPENDENCY.json](../metadata/M09_CORE_DEPENDENCY.json). The technical package ID remains `@prompt-skills/h3-prompt-director`; the product and packaged Skill are Hairuibo Director Core. Workstation production code imports only the package root through the Main-owned native ESM loader, without copying or importing implementation files.
