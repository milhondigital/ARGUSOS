import { createRoot } from "react-dom/client";
import { App } from "@/App";
import { setTransport } from "@/lib/api";
import { mockFetch } from "./mock";

setTransport(mockFetch);
createRoot(document.getElementById("root")!).render(<App urls={false} />);
