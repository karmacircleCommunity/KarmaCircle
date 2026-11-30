import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { errorMessages } from "../utils/validation";

type RequestPart = "body" | "query" | "params";

export function validate(schema: z.ZodType, part: RequestPart = "body") {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result: unknown = schema.parse(req[part], {
      error: errorMessages,
    });
    req[part] = result as never;
    next();
  };
}
