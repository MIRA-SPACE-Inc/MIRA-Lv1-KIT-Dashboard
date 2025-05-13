import React, { useState } from "react";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";

type Creds = { baseUrl: string; user: string; pass: string };

export default function App() {
  const [creds, setCreds] = useState<Creds | null>(null);
  return creds ? <Dashboard {...creds} /> : <Login onLogin={setCreds} />;
}
