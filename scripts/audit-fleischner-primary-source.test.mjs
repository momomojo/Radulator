#!/usr/bin/env node
import { runSourceReview } from "./lib/fleischner-source-review.mjs";

process.exitCode = await runSourceReview(process.env);
