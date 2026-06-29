import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";

export type ToolInputSchema = {
    [key: string]: unknown;
    type: "object";
    properties?: Record<string, object>;
    required?: string[];
};

export type GatewayConfig = {
    server: GatewayServerConfig;
    client: GatewayClientConfig;
    servers: McpConnectionConfig[];
}

export type GatewayClientConfig = {
    name: string;
    version: string;
}

export type GatewayServerConfig = {
    name: string;
    version: string;
}

export type McpConnectionConfig = {
    name: string;
    description?: string;
    transport: "stdio" | "http";
    stdio?: StdioConfig;
    websocket?: WebSocketConfig;
    http?:  HttpConfig;
    clientWhitelist: string[];
    prefix: string;
}

export type StdioConfig = {
    command: string;
    args: string[];
}

export type HttpConfig = {
    url: string;
    headers?: Record<string, string>;
    auth?: {
        username: string;
        password: string;
    }
};

export type WebSocketConfig = {
    url: string;
    headers?: Record<string, string>;
    auth?: {
        username: string;
        password: string;
    }
};


export interface ToolDefinition<TArgs = unknown, TResult = unknown> {
    name: string;
    description: string;
    inputSchema: ToolInputSchema;
    execute(args: TArgs): Promise<TResult>;
    annotations?: ToolAnnotations;
}
