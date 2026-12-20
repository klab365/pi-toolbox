const { chmodSync, cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");

const root = resolve(__dirname, "..");
const packagesDir = join(root, "packages");
const agentDir = mkdtempSync(join(tmpdir(), "pi-toolbox-dev-agent-"));

function walk(dir, predicate, results = []) {
	if (!existsSync(dir)) return results;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) walk(path, predicate, results);
		else if (entry.isFile() && predicate(path)) results.push(path);
	}
	return results;
}

try {
	const packages = readdirSync(packagesDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => join(packagesDir, entry.name))
		.filter((packageDir) => existsSync(join(packageDir, "package.json")));

	// A fresh agent directory isolates personal Pi packages, extensions, prompts, themes, and auth.json.
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages }, null, 2));

	// ~/.agents/skills is discovered separately from the agent directory; disable it and add only toolbox skills.
	const piArgs = ["--agent-dir", agentDir, "--no-skills"];
	for (const packageDir of packages) {
		for (const skillFile of walk(join(packageDir, "skills"), (file) => file.endsWith("SKILL.md"))) {
			piArgs.push("--skill", skillFile);
		}
	}

	// Copy provider catalog and auth so model discovery reflects the user's subscriptions.
	// Do not copy settings, extensions, skills, prompts, or MCP configuration.
	const userAgentDir = join(homedir(), ".pi", "agent");
	for (const file of ["models-store.json", "auth.json"]) {
		const source = join(userAgentDir, file);
		if (existsSync(source)) cpSync(source, join(agentDir, file));
	}
	const copiedAuth = join(agentDir, "auth.json");
	if (existsSync(copiedAuth)) chmodSync(copiedAuth, 0o600);

	const result = spawnSync("pi", [...piArgs, ...process.argv.slice(2)], {
		cwd: root,
		env: process.env,
		stdio: "inherit",
	});
	if (result.error) throw result.error;
	process.exitCode = result.status ?? 1;
} finally {
	rmSync(agentDir, { recursive: true, force: true });
}
