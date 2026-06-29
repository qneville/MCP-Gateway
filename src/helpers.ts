import { readFile } from "node:fs/promises";
import path from "node:path";

import type { GatewayConfig } from "./types.js";

const DEFAULT_CONFIG_PATH = "config.json";

const getConfigPathFromArgs = (argv: string[]): string => {
    const configFlagIndex = argv.indexOf("-c");

    if (configFlagIndex === -1) {
        return path.resolve(process.cwd(), DEFAULT_CONFIG_PATH);
    }

    const configPath = argv[configFlagIndex + 1];
    if (!configPath) {
        throw new Error("Missing value for -c");
    }

    return path.resolve(process.cwd(), configPath);
};

export const getConfig = async (argv: string[] = process.argv.slice(2)): Promise<GatewayConfig> => {
    const configPath = getConfigPathFromArgs(argv);
    const configContents = await readFile(configPath, "utf-8");

    return JSON.parse(configContents) as GatewayConfig;
};
