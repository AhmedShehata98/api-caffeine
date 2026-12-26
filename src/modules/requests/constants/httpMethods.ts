import type { HttpMethod } from "../../../lib/ipc/bindings/request";

export const httpMethods: readonly HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
