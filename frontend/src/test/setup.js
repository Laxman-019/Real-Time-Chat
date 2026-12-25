import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Without Vitest globals, React Testing Library can't clean up by itself
afterEach(() => cleanup());