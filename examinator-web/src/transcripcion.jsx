// Página suelta que sirve servidor_ia.py a cualquier equipo de la red.
import { createRoot } from "react-dom/client";
import Transcripciones from "./components/Transcripciones.jsx";

createRoot(document.getElementById("root")).render(<Transcripciones />);
