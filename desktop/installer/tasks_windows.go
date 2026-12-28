package main

// helperTasks starts the names of the tasks "Copy open files without asking"
// sets up, one per user, as shadowTaskName in desktop/shadow.go writes them.
var helperTasks = name + " Shadow Copies "

// endHelperTasks removes every such task that runs anything but exe. They run
// as the system, so one left behind would run whatever somebody puts at a path
// the program was removed from.
func endHelperTasks(exe string) error {
	const script = `$ErrorActionPreference = 'Stop'
	Get-ScheduledTask -TaskPath '\' -TaskName "$env:ARROWLOOP_TASKS*" -ErrorAction SilentlyContinue |
		Where-Object { $_.Actions.Execute -ine $env:ARROWLOOP_EXE } |
		Unregister-ScheduledTask -Confirm:$false
	exit 0`
	return powershell("remove the shadow copy tasks", script, "ARROWLOOP_TASKS="+helperTasks, "ARROWLOOP_EXE="+exe)
}
