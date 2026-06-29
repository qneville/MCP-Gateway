import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { CallToolResult, CompatibilityCallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";

import type { GatewayServerConfig, McpConnectionConfig } from "./types.js";

type McpListedTool = Tool;

/* 
    Handle a connection to the MCP server using the given gateway and server configurations.

    This class transforms the tool names and descriptions to be compatible with the MCP server.
*/
export class MCPClient {
    private readonly mcp: Client;
    private readonly server: McpConnectionConfig;
    
    private transport: StdioClientTransport | null;
    private tools: McpListedTool[];

    constructor(gateway: GatewayServerConfig, server: McpConnectionConfig) {
        this.tools = [];
        this.server = server;

        this.mcp = new Client({
            name: gateway.name,
            version: gateway.version,
        });

        this.transport = null;
    }

    async connectToServer() {
        this.transport = new StdioClientTransport({
            command: this.server?.stdio?.command as unknown as string,
            args: this.server?.stdio?.args,
        });

        await this.mcp.connect(this.transport);

        const toolsResult = await this.mcp.listTools();
        this.tools = toolsResult.tools;
    }

    getTools(): McpListedTool[] {
        return this.tools;
    }

    async callTool(name: string, args: Record<string, unknown> | undefined): Promise<CallToolResult> {
        const result = await this.mcp.callTool({
            name,
            arguments: args,
        });

        if (this._isCallToolResult(result)) {
            return result;
        }

        return this._normalizeCompatibilityToolResult(result);
    }

    private _isCallToolResult(result: CallToolResult | CompatibilityCallToolResult): result is CallToolResult {
        return "content" in result;
    }

    private _normalizeCompatibilityToolResult(result: CompatibilityCallToolResult): CallToolResult {
        return {
            content: [
                {
                    type: "text",
                    text: JSON.stringify(result.toolResult, null, 2),
                },
            ],
        };
    }
}
