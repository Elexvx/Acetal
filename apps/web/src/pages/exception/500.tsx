import { StandaloneStatusRoute } from "./standalone-status";

export default function ServerErrorRoute() {
  return <StandaloneStatusRoute status="500" />;
}
