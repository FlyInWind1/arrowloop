package hook

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

// The desktop app has no console, so cmd.exe started from it would open a
// console window of its own for as long as the command runs, and closing that
// window would stop the command.
func TestTheShellOpensNoConsoleWindow(t *testing.T) {
	cmd, done, err := shell(context.Background(), "exit 0")
	if err != nil {
		t.Fatal(err)
	}
	defer done()
	if cmd.SysProcAttr.CreationFlags&windows.CREATE_NO_WINDOW == 0 {
		t.Errorf("cmd.exe starts with the flags %#x, which open a console window", cmd.SysProcAttr.CreationFlags)
	}
}

// runSeen runs command with every SEEN in it replaced by the path of a new
// file, and returns what the command wrote there.
func runSeen(t *testing.T, command string) (string, error) {
	t.Helper()
	seen := filepath.Join(t.TempDir(), "seen")
	err := Run(context.Background(), strings.ReplaceAll(command, "SEEN", `"`+seen+`"`), nil)
	got, _ := os.ReadFile(seen)
	return strings.TrimSpace(string(got)), err
}

func TestACommentLineLeavesTheLinesAfterItToRun(t *testing.T) {
	for _, comment := range []string{"rem stop the database", ":: stop the database"} {
		got, err := runSeen(t, comment+"\r\necho started> SEEN\r\nexit 4")
		if got != "started" {
			t.Errorf("after %q the next line did not run", comment)
		}
		if err == nil {
			t.Errorf("after %q a command whose last line exits 4 passed", comment)
		}
	}
}

func TestAVariableSetOnOneLineIsSeenOnTheNext(t *testing.T) {
	got, err := runSeen(t, "set NAME=db\r\necho [%NAME%]> SEEN")
	if err != nil {
		t.Fatal(err)
	}
	if got != "[db]" {
		t.Errorf("the second line wrote %q, want [db]", got)
	}
}

func TestABlockMaySpanLines(t *testing.T) {
	got, err := runSeen(t, "if exist . (\r\n  echo inside> SEEN\r\n)")
	if err != nil {
		t.Fatal(err)
	}
	if got != "inside" {
		t.Errorf("the block wrote %q, want inside", got)
	}
}

func TestACommandOfSeveralLinesKeepsNamesOutsideTheCodePage(t *testing.T) {
	name := filepath.Join(t.TempDir(), "Müller ☂ Фото")
	if err := Run(context.Background(), "set NAME=db\r\necho %NAME%> \""+name+"\"", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(name); err != nil {
		t.Errorf("the command did not write %s: %v", name, err)
	}
}

// A command of one line keeps the rules of cmd /C that it was written for,
// where a for variable has one percent sign and a batch file wants two.
func TestAOneLineCommandFollowsTheCommandLinesRules(t *testing.T) {
	got, err := runSeen(t, "for %i in (photos) do echo %i> SEEN")
	if err != nil {
		t.Fatal(err)
	}
	if got != "photos" {
		t.Errorf("the loop wrote %q, want photos", got)
	}
}

// planting returns values that write a file where cmd reads them as part of
// the command, and the path of that file.
func planting(t *testing.T) ([]string, string) {
	planted := filepath.Join(t.TempDir(), "planted")
	return []string{
		"a&echo x> " + planted,
		"a|more> " + planted,
		`a" & echo x> ` + planted + ` & rem "`,
		"a\r\necho x> " + planted,
		"a%CMDCMDLINE:~-1%&echo x> " + planted,
		"a%CMDCMDLINE:~-1%&copy nul " + planted,
		"a) else (copy nul " + planted,
	}, planted
}

func TestTextAddsNoCommandOfItsOwn(t *testing.T) {
	values, planted := planting(t)
	for _, command := range []string{"echo %WHY%", `echo "%WHY%"`, "echo first\r\necho %WHY%", "call echo %WHY%", "if exist missing ( echo %WHY% )"} {
		for _, why := range values {
			for _, text := range []string{Text(why), Reason(why)} {
				_ = Run(context.Background(), command, map[string]string{"WHY": text})
				if _, err := os.Stat(planted); err == nil {
					t.Fatalf("%q ran what the text %q says", command, why)
				}
			}
		}
	}
}

func TestAPathAddsNoCommandOfItsOwn(t *testing.T) {
	values, planted := planting(t)
	for _, command := range []string{
		"echo %LEFT%", `echo "%LEFT%"`, `echo "a" %left%`, `echo ^"%LEFT%^"`, "echo first\r\necho %LEFT%", "echo %LEFT:x=y%",
		"echo ^\r\n\"%LEFT%\"", "if exist missing ( echo %LEFT% )", "if exist missing (\r\necho %LEFT%\r\n)",
		`echo "%LEFT%" | more`, `cmd /c echo "%LEFT%"`, `for /f %i in ('dir /b "%LEFT%"') do echo %i`,
	} {
		for _, left := range values {
			_ = Run(context.Background(), command, map[string]string{"LEFT": left})
			if _, err := os.Stat(planted); err == nil {
				t.Fatalf("%q ran what the path %q says", command, left)
			}
		}
	}
}

func TestAPathArrivesInQuotesAsItIs(t *testing.T) {
	seen := filepath.Join(t.TempDir(), "seen")
	const path = `D:\Jo Müller (home)\R&B, it's 100%\Fotos`
	if err := Run(context.Background(), "rem\r\necho \"%LEFT%\"> \""+seen+`"`, map[string]string{"LEFT": path}); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(seen); strings.TrimSpace(string(got)) != `"`+path+`"` {
		t.Errorf("the command got %s, want %q", got, path)
	}
}

func TestAReasonWithBracketsPrintsInsideABlock(t *testing.T) {
	seen := filepath.Join(t.TempDir(), "seen")
	err := Run(context.Background(), `if exist . ( echo %WHY%> "`+seen+`" )`, map[string]string{"WHY": Reason("denied (code 5)")})
	if err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(seen); strings.TrimSpace(string(got)) != "denied [code 5]" {
		t.Errorf("the command got %q", got)
	}
}

func TestAPathWithBracketsNeedsQuotesOnlyInABlock(t *testing.T) {
	left := map[string]string{"LEFT": `D:\Photos(old)`}
	if err := Run(context.Background(), "echo %LEFT%", left); err != nil {
		t.Errorf("outside a block: %v", err)
	}
	if err := Run(context.Background(), `if exist . ( echo "%LEFT%" )`, left); err != nil {
		t.Errorf("in quotes inside a block: %v", err)
	}
	if err := Run(context.Background(), "if exist . ( echo %LEFT% )", left); err == nil {
		t.Error("without quotes inside a block the command ran")
	}
}

func TestAnUnquotedPathCmdWouldSplitStopsTheCommand(t *testing.T) {
	err := Run(context.Background(), "echo %LEFT%", map[string]string{"LEFT": `D:\R&B`})
	if err == nil || !strings.Contains(err.Error(), `"%LEFT%"`) {
		t.Errorf("got %v, want an error that asks for quotes around %%LEFT%%", err)
	}
}

func TestTheShellIsTheOneWindowsCameWith(t *testing.T) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join(system, "hostname.exe"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "cmd.exe"), body, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	got, err := runSeen(t, "echo here> SEEN")
	if err != nil || got != "here" {
		t.Errorf("the command wrote %q, %v", got, err)
	}
}
