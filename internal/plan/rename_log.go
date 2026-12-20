package plan

import "context"

type renameLogKey struct{}

// WithRenameLog puts a sink in ctx for detectRenames to explain why a delete
// and a copy did or did not fold into a move. A nil sink is a no-op.
func WithRenameLog(ctx context.Context, log func(string, ...any)) context.Context {
	return context.WithValue(ctx, renameLogKey{}, log)
}

func renameLog(ctx context.Context) func(string, ...any) {
	if log, ok := ctx.Value(renameLogKey{}).(func(string, ...any)); ok && log != nil {
		return log
	}
	return func(string, ...any) {}
}
