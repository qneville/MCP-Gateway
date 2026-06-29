import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
const WEATHER_API_BASE = "https://api.weather.gc.ca";
const USER_AGENT = "mcp-server-typescript-canada/1.0";
const CANADIAN_PROVINCES_AND_TERRITORIES = new Set([
    "AB",
    "BC",
    "MB",
    "NB",
    "NL",
    "NS",
    "NT",
    "NU",
    "ON",
    "PE",
    "QC",
    "SK",
    "YT",
]);
const server = new McpServer({
    name: "weather",
    version: "1.0.0",
});
async function makeRequest(url) {
    try {
        const response = await fetch(url, {
            headers: {
                "User-Agent": USER_AGENT,
                Accept: "application/geo+json, application/json",
            },
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json());
    }
    catch (error) {
        console.error(`Error making request to ${url}:`, error);
        return null;
    }
}
function cleanText(text, maxLength = 320) {
    if (!text) {
        return "Unavailable";
    }
    const normalized = text.replace(/\s+/g, " ").trim();
    return normalized.length > maxLength
        ? `${normalized.slice(0, maxLength - 3)}...`
        : normalized;
}
function formatAlert(alert) {
    const props = alert.properties;
    return [
        `Alert: ${props.alert_name_en ?? "Unknown"}`,
        `Region: ${props.feature_name_en ?? "Unknown"}`,
        `Type: ${props.alert_type ?? "Unknown"}`,
        `Severity: ${props.risk_colour_en ?? "Unknown"}`,
        `Status: ${props.status_en ?? "Unknown"}`,
        `Published: ${props.publication_datetime ?? "Unknown"}`,
        `Expires: ${props.expiration_datetime ?? "Unknown"}`,
        `Summary: ${cleanText(props.alert_text_en)}`,
        "---",
    ].join("\n");
}
function getForecastTemperature(forecast, kind) {
    const temperatures = forecast.temperatures?.temperature ?? [];
    const match = temperatures.find((entry) => entry.class?.en?.toLowerCase() === kind);
    const value = match?.value?.en;
    const units = match?.units?.en ?? "C";
    return value === undefined ? null : `${value} ${units}`;
}
function formatHourlyForecast(hourly) {
    const temperature = hourly.temperature?.value?.en;
    const tempUnit = hourly.temperature?.units?.en ?? "C";
    const windSpeed = hourly.wind?.speed?.value?.en;
    const windUnits = hourly.wind?.speed?.units?.en ?? "km/h";
    const windDirection = hourly.wind?.direction?.value?.en ?? "";
    const gust = hourly.wind?.gust?.value?.en;
    const precipChance = hourly.lop?.value?.en;
    const windText = windSpeed === undefined
        ? "Unavailable"
        : `${windDirection} ${windSpeed} ${windUnits}`.trim();
    return [
        `${hourly.timestamp ?? "Unknown time"}: ${hourly.condition?.en ?? "Unavailable"}`,
        `Temperature: ${temperature ?? "Unavailable"} ${tempUnit}`,
        `Wind: ${windText}${gust === undefined ? "" : `, gust ${gust} ${windUnits}`}`,
        `Precipitation chance: ${precipChance === undefined ? "Unavailable" : `${precipChance}%`}`,
    ].join("\n");
}
async function fetchProvinceAlerts(province) {
    const url = new URL(`${WEATHER_API_BASE}/collections/weather-alerts/items`);
    url.searchParams.set("f", "json");
    url.searchParams.set("lang", "en");
    url.searchParams.set("province", province);
    url.searchParams.set("limit", "20");
    const response = await makeRequest(url.toString());
    return response?.features ?? null;
}
async function fetchCityForecast(city) {
    const url = new URL(`${WEATHER_API_BASE}/collections/citypageweather-realtime/items`);
    url.searchParams.set("f", "json");
    url.searchParams.set("lang", "en");
    url.searchParams.set("q", city);
    url.searchParams.set("limit", "10");
    const response = await makeRequest(url.toString());
    return response?.features ?? null;
}
function selectBestCityMatch(city, matches) {
    const normalizedQuery = city.trim().toLowerCase();
    return (matches.find((match) => match.properties.name?.en?.toLowerCase() === normalizedQuery) ??
        matches.find((match) => `${match.properties.name?.en ?? ""} ${match.properties.region?.en ?? ""}`
            .toLowerCase()
            .includes(normalizedQuery)) ??
        matches[0] ??
        null);
}
server.registerTool("get_alerts", {
    description: "Get active Environment Canada weather alerts for a Canadian province or territory.",
    inputSchema: {
        province: z
            .string()
            .trim()
            .length(2)
            .transform((value) => value.toUpperCase())
            .refine((value) => CANADIAN_PROVINCES_AND_TERRITORIES.has(value), "Use a Canadian province or territory code such as ON, BC, QC, or YT.")
            .describe("Two-letter Canadian province or territory code, for example ON or BC."),
    },
}, async ({ province }) => {
    const alerts = await fetchProvinceAlerts(province);
    if (alerts === null) {
        return {
            content: [
                {
                    type: "text",
                    text: `Failed to retrieve alerts for ${province} from Environment Canada.`,
                },
            ],
        };
    }
    if (alerts.length === 0) {
        return {
            content: [
                {
                    type: "text",
                    text: `No active Environment Canada alerts found for ${province}.`,
                },
            ],
        };
    }
    return {
        content: [
            {
                type: "text",
                text: `Active alerts for ${province}:\n\n${alerts.map(formatAlert).join("\n")}`,
            },
        ],
    };
});
server.registerTool("get_forecast", {
    description: "Get the current conditions and forecast for a Canadian city from Environment Canada.",
    inputSchema: {
        city: z
            .string()
            .trim()
            .min(2)
            .describe("Canadian city name, for example Toronto, Vancouver, or Halifax."),
    },
}, async ({ city }) => {
    const matches = await fetchCityForecast(city);
    if (matches === null) {
        return {
            content: [
                {
                    type: "text",
                    text: `Failed to retrieve the forecast for ${city} from Environment Canada.`,
                },
            ],
        };
    }
    const forecast = selectBestCityMatch(city, matches);
    if (!forecast) {
        return {
            content: [
                {
                    type: "text",
                    text: `No Canadian forecast match found for "${city}". Try a larger nearby city or a more specific name.`,
                },
            ],
        };
    }
    const current = forecast.properties.currentConditions;
    const dailyForecasts = forecast.properties.forecastGroup?.forecasts?.slice(0, 5) ?? [];
    const hourlyForecasts = forecast.properties.hourlyForecastGroup?.hourlyForecasts?.slice(0, 3) ?? [];
    const warnings = forecast.properties.warnings ?? [];
    const dailyText = dailyForecasts.length === 0
        ? "No daily forecast available."
        : dailyForecasts
            .map((entry) => {
            const high = getForecastTemperature(entry, "high");
            const low = getForecastTemperature(entry, "low");
            const temperatureBits = [high ? `High ${high}` : null, low ? `Low ${low}` : null].filter(Boolean);
            return [
                `${entry.period?.textForecastName?.en ?? "Forecast"}:`,
                temperatureBits.length > 0 ? temperatureBits.join(", ") : entry.temperatures?.textSummary?.en ?? "Temperature unavailable",
                cleanText(entry.textSummary?.en, 220),
            ].join("\n");
        })
            .join("\n---\n");
    const hourlyText = hourlyForecasts.length === 0
        ? "No hourly forecast available."
        : hourlyForecasts.map(formatHourlyForecast).join("\n---\n");
    const warningText = warnings.length === 0
        ? "No active city-level warnings listed."
        : warnings
            .map((warning) => [
            `${warning.type?.en ?? "Warning"}: ${warning.description?.en ?? "Unavailable"}`,
            `Expires: ${warning.expiryTime?.en ?? "Unknown"}`,
        ].join("\n"))
            .join("\n---\n");
    const text = [
        `Forecast for ${forecast.properties.name?.en ?? city}, ${forecast.properties.region?.en ?? "Canada"}`,
        `Updated: ${forecast.properties.lastUpdated ?? "Unknown"}`,
        "",
        "Current conditions:",
        `Condition: ${current?.condition?.en ?? "Unavailable"}`,
        `Temperature: ${current?.temperature?.value?.en ?? "Unavailable"} ${current?.temperature?.units?.en ?? "C"}`,
        `Humidity: ${current?.relativeHumidity?.value?.en ?? "Unavailable"}${current?.relativeHumidity?.units?.en ?? "%"}`,
        `Wind: ${current?.wind?.direction?.value?.en ?? ""} ${current?.wind?.speed?.value?.en ?? "Unavailable"} ${current?.wind?.speed?.units?.en ?? "km/h"}${current?.wind?.gust?.value?.en === undefined ? "" : `, gust ${current.wind.gust.value.en} ${current.wind.gust.units?.en ?? "km/h"}`}`.trim(),
        `Pressure: ${current?.pressure?.value?.en ?? "Unavailable"} ${current?.pressure?.units?.en ?? "kPa"}${current?.pressure?.tendency?.en ? ` (${current.pressure.tendency.en})` : ""}`,
        "",
        "Daily forecast:",
        dailyText,
        "",
        "Next hourly periods:",
        hourlyText,
        "",
        "Warnings:",
        warningText,
    ].join("\n");
    return {
        content: [
            {
                type: "text",
                text,
            },
        ],
    };
});
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Canadian weather MCP server running on stdio");
}
main().catch((error) => {
    console.error("Fatal error in main():", error);
    process.exit(1);
});
