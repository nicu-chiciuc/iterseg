import "@ui-sdk/core/web.css";
import "./styles.css";
import { render } from "@solidjs/web";
import { App } from "./App";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app element.");
render(() => <App />, root);
