import "@fontsource-variable/inter";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { connect } from "./state";
import "./styles.css";

const quick = location.hash === "#quick";
document.documentElement.classList.toggle("quick-window", quick);
void connect();
createRoot(document.getElementById("root")!).render(<App quick={quick} />);
