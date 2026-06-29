import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL = process.env.OPENAI_MODEL ?? "gpt-4.1-mini";
const SERVER_PATH = path.resolve(__dirname, "build/index.js");

function createOpenAITool(tool) {
    return {
        type: "function",
        name: tool.name,
        description: tool.description ?? "",
        parameters: tool.inputSchema ?? {
            type: "object",
            properties: {},
        },
        strict: false,
    };
}

function formatToolResult(result) {
    if (!result?.content?.length) {
        return "Tool returned no content.";
    }

    return result.content
        .map((item) => {
            if (item.type === "text") {
                return item.text;
            }

            return JSON.stringify(item, null, 2);
        })
        .join("\n\n");
}

function extractOutputText(response) {
    if (response.output_text?.trim()) {
        return response.output_text.trim();
    }

    const messages = response.output.filter((item) => item.type === "message");
    const text = messages
        .flatMap((message) => message.content)
        .filter((content) => content.type === "output_text")
        .map((content) => content.text)
        .join("\n")
        .trim();

    return text || "No text response returned.";
}

function parseToolArguments(rawArguments) {
    if (!rawArguments?.trim()) {
        return {};
    }

    return JSON.parse(rawArguments);
}

async function runPrompt(openai, mcpClient, tools, prompt) {
    let response = await openai.responses.create({
        model: MODEL,
        input: prompt,
        tools,
    });

    while (true) {
        const toolCalls = response.output.filter((item) => item.type === "function_call");

        if (toolCalls.length === 0) {
            return extractOutputText(response);
        }

        const toolOutputs = [];

        for (const toolCall of toolCalls) {
            output.write(`\n[tool] ${toolCall.name}\n`);

            try {
                const result = await mcpClient.callTool({
                    name: toolCall.name,
                    arguments: parseToolArguments(toolCall.arguments),
                });

                toolOutputs.push({
                    type: "function_call_output",
                    call_id: toolCall.call_id,
                    output: formatToolResult(result),
                });
            } catch (error) {
                toolOutputs.push({
                    type: "function_call_output",
                    call_id: toolCall.call_id,
                    output: `Tool call failed: ${error instanceof Error ? error.message : String(error)}`,
                });
            }
        }

        response = await openai.responses.create({
            model: MODEL,
            previous_response_id: response.id,
            input: toolOutputs,
            tools,
        });
    }
}

async function main() {
    if (!process.env.OPENAI_API_KEY) {
        throw new Error("OPENAI_API_KEY is required.");
    }

    const mcpClient = new Client({
        name: "mcp-openai-client",
        version: "0.0.1",
    });

    const transport = new StdioClientTransport({
        command: "node",
        args: [SERVER_PATH],
    });

    await mcpClient.connect(transport);

    const listedTools = await mcpClient.listTools();
    const tools = listedTools.tools.map(createOpenAITool);

    output.write(`Connected to MCP server at ${SERVER_PATH}\n`);
    output.write(`Using OpenAI model ${MODEL}\n\n`);
    output.write("Available tools:\n");

    for (const tool of listedTools.tools) {
        output.write(`- ${tool.name}: ${tool.description ?? "No description"}\n`);
    }

    output.write('\nEnter a prompt, or type "quit" to exit.\n');

    const rl = createInterface({ input, output });

    try {
        while (true) {
            const prompt = (await rl.question("\n> ")).trim();

            if (prompt.toLowerCase() === "quit") {
                break;
            }

            if (!prompt) {
                continue;
            }

            const answer = await runPrompt(openai, mcpClient, tools, prompt);
            output.write(`\n${answer}\n`);
        }
    } finally {
        rl.close();
        await transport.close();
    }
}

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
