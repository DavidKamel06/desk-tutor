import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Contains camera-view crashes so the rest of the Study page keeps working. */
export class CameraErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; key: number }> {
  override state = { failed: false, key: 0 };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.error("camera view crashed", error);
  }
  override render() {
    if (this.state.failed)
      return (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border bg-paper p-8 text-center">
          <p className="text-lg">Något gick fel med kameravyn – försök igen</p>
          <Button onClick={() => this.setState((s) => ({ failed: false, key: s.key + 1 }))}>Försök igen</Button>
        </div>
      );
    return <div key={this.state.key} className="contents">{this.props.children}</div>;
  }
}
