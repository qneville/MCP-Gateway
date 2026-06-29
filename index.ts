#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
    CallToolRequestSchema,
    ListToolsRequestSchema,
    McpError,
    ErrorCode,
    type Tool,
} from "@modelcontextprotocol/sdk/types.js";

import type { GatewayConfig } from "./src/types.js";
import { getConfig } from "./src/helpers.js";
import { MCPClient } from "./src/mcp_client.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp";

type RoutedTool = {
    client: MCPClient;
    tool: Tool;
};

let server: McpServer;

// Parse our config and initialize the server
async function serverMain() {
    // Get the config
    const config: GatewayConfig = await getConfig();

    server = new McpServer({
        name: config.server.name,
        version: config.server.version,
    }, {
        capabilities: {
            tools: {},
        },
    });

    const routedTools = new Map<string, RoutedTool>();

    for (const serverConfig of config.servers) {
        const mcpClient = new MCPClient(config.server, serverConfig);
        await mcpClient.connectToServer();

        const tools = mcpClient.getTools();
        tools.forEach((tool) => {

            // Rename the tools using our optiional prefixes to avoid conflicts
            const gatewayToolName = `${serverConfig?.prefix}${tool.name}`;
            routedTools.set(gatewayToolName, {
                client: mcpClient,
                tool,
            });
        });
    }

    // List our tools from the routed tools
    server.server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: Array.from(routedTools.entries()).map(([name, routedTool]) => ({
            ...routedTool.tool,
            name,
        })),
    }));


    // Forward the tool call
    server.server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const routedTool = routedTools.get(request.params.name);
        if (!routedTool) {
            throw new McpError(
                ErrorCode.InvalidParams,
                `Unknown tool: ${request.params.name}`,
            );
        }

        return routedTool.client.callTool(
            routedTool.tool.name,
            request.params.arguments as Record<string, unknown> | undefined,
        );
    });

    // Serve it up
    const transport = new StdioServerTransport();
    await server.connect(transport);
}

serverMain().catch((error) => {
    console.error("Fatal error in main():", error);
    process.exit(1);
});
