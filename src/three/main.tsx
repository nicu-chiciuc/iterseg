import "@ui-sdk/core/web.css";
import "../styles.css";
import "./styles3.css";
import { render } from "@solidjs/web";
import { App3 } from "./App3";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app element.");
render(() => <App3 />, root);
