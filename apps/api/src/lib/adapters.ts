import type {
  Clock,
  IdGenerator,
  Logger,
  LogFields,
} from "@repo/application/v1";

export const systemClock: Clock = {
  now: () => new Date(),
};

export const systemIds: IdGenerator = {
  next: () => crypto.randomUUID(),
};

function emit(
  level: "debug" | "info" | "warn" | "error",
  event: string,
  fields?: LogFields,
): void {
  const record = {
    level,
    event,
    time: new Date().toISOString(),
    ...fields,
  };
  const line = JSON.stringify(record);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function createJsonLogger(): Logger {
  return {
    debug: (event, fields) => emit("debug", event, fields),
    info: (event, fields) => emit("info", event, fields),
    warn: (event, fields) => emit("warn", event, fields),
    error: (event, fields) => emit("error", event, fields),
  };
}
