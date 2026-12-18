package main

import (
	"context"
	"testing"

	"github.com/Autumn-27/artex/agent"
)

// The shutdown cause must survive the parent context being cancelled first;
// losing it would drop the diagnostic on every graceful stop.
func TestShutdownContextPreservesNamedCause(t *testing.T) {
	signalCtx, signalCancel := context.WithCancel(context.Background())
	ctx, shutdown := shutdownContext(signalCtx)
	defer shutdown(nil)
	signalCancel()
	<-ctx.Done()
	if code, _, _, ok := agent.AbortReason(ctx); !ok || code != "shutdown" {
		t.Fatalf("code=%q ok=%v, want shutdown", code, ok)
	}
}

func TestValidateLoopbackAddr(t *testing.T) {
	for _, okAddr := range []string{"127.0.0.1:8787", "localhost:8787", "[::1]:8787"} {
		if err := validateLoopbackAddr(okAddr, false); err != nil {
			t.Fatalf("expected %q to be allowed, got %v", okAddr, err)
		}
	}
	for _, badAddr := range []string{"0.0.0.0:8787", ":8787", "192.168.1.10:8787", "invalid"} {
		if err := validateLoopbackAddr(badAddr, false); err == nil {
			t.Fatalf("expected %q to be rejected when allowContainerBind=false", badAddr)
		}
	}
	if err := validateLoopbackAddr("0.0.0.0:8787", true); err != nil {
		t.Fatalf("expected 0.0.0.0:8787 to be allowed when allowContainerBind=true, got %v", err)
	}
	if err := validateLoopbackAddr("192.168.1.10:8787", true); err == nil {
		t.Fatal("expected specific non-loopback LAN IP to remain rejected even in container mode")
	}
}
