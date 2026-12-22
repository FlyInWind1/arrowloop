package security

import (
	"bytes"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"filippo.io/age"
)

const sampleConfig = `{
  "jobs": [{"name": "photos", "left": "/a", "right": "/b"}],
  "webAddr": ":8420"
}
`

func TestABackupWithoutAPasswordCarriesTheKeyInTheClear(t *testing.T) {
	doc, err := AddBackupKey([]byte(sampleConfig), keyA, "")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(doc, []byte(hex.EncodeToString(keyA))) {
		t.Errorf("the key is not in the backup:\n%s", doc)
	}
	rest, key, err := TakeBackupKey(doc, "")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(key, keyA) {
		t.Errorf("got the key %x", key)
	}
	sameConfig(t, rest, sampleConfig)
}

func TestABackupWithAPasswordOpensOnlyWithIt(t *testing.T) {
	doc, err := AddBackupKey([]byte(sampleConfig), keyA, "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(doc, []byte(hex.EncodeToString(keyA))) {
		t.Fatalf("the key stands in the clear in a backup with a password:\n%s", doc)
	}
	if _, _, err := TakeBackupKey(doc, ""); !errors.Is(err, ErrBackupLocked) {
		t.Errorf("without the password: %v", err)
	}
	if _, _, err := TakeBackupKey(doc, "battery staple"); !errors.Is(err, ErrBackupPassword) {
		t.Errorf("with a wrong password: %v", err)
	}
	rest, key, err := TakeBackupKey(doc, "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(key, keyA) {
		t.Errorf("got the key %x", key)
	}
	sameConfig(t, rest, sampleConfig)
}

func TestABackupWithoutAKeyComesBackAsItWas(t *testing.T) {
	for _, password := range []string{"", "anything"} {
		rest, key, err := TakeBackupKey([]byte(sampleConfig), password)
		if err != nil {
			t.Fatal(err)
		}
		if key != nil || string(rest) != sampleConfig {
			t.Errorf("an older backup changed: key %x, file\n%s", key, rest)
		}
	}
}

func TestTheBackupKeepsTheFileAsItWasWritten(t *testing.T) {
	doc, err := AddBackupKey([]byte(sampleConfig), keyA, "")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(string(doc), strings.TrimPrefix(sampleConfig, "{")) {
		t.Errorf("the configuration was rewritten:\n%s", doc)
	}

	empty, err := AddBackupKey([]byte("{}"), keyA, "")
	if err != nil {
		t.Fatal(err)
	}
	if !json.Valid(empty) {
		t.Errorf("a backup of an empty file is no JSON: %s", empty)
	}
}

func TestADamagedKeyInABackupIsRefused(t *testing.T) {
	for name, doc := range map[string]string{
		"not hex":    `{"appKey": {"plain": "zz"}, "jobs": []}`,
		"too short":  `{"appKey": {"plain": "abcd"}, "jobs": []}`,
		"not base64": `{"appKey": {"age": "%%%"}, "jobs": []}`,
		"neither":    `{"appKey": {}, "jobs": []}`,
	} {
		t.Run(name, func(t *testing.T) {
			if _, _, err := TakeBackupKey([]byte(doc), "pw"); err == nil || errors.Is(err, ErrBackupPassword) {
				t.Errorf("got %v", err)
			}
		})
	}
}

func sameConfig(t *testing.T, got []byte, want string) {
	t.Helper()
	var a, b map[string]any
	if err := json.Unmarshal(got, &a); err != nil {
		t.Fatalf("%v:\n%s", err, got)
	}
	if err := json.Unmarshal([]byte(want), &b); err != nil {
		t.Fatal(err)
	}
	if _, ok := a[backupKeyField]; ok {
		t.Errorf("the key stays in the restored configuration:\n%s", got)
	}
	ga, _ := json.Marshal(a)
	gb, _ := json.Marshal(b)
	if !bytes.Equal(ga, gb) {
		t.Errorf("the configuration came back as\n%s\nrather than\n%s", got, want)
	}
}

// sealedAt locks data with password at scrypt work factor work, as another
// tool might have written it.
func sealedAt(t *testing.T, data []byte, password string, work int) string {
	t.Helper()
	to, err := age.NewScryptRecipient(password)
	if err != nil {
		t.Fatal(err)
	}
	to.SetWorkFactor(work)
	var box bytes.Buffer
	w, err := age.Encrypt(&box, to)
	if err != nil {
		t.Fatal(err)
	}
	w.Write(data)
	w.Close()
	return base64.StdEncoding.EncodeToString(box.Bytes())
}

func TestABackupIsSealedAtWorkFactor16(t *testing.T) {
	doc, err := AddBackupKey([]byte(sampleConfig), keyA, "pw")
	if err != nil {
		t.Fatal(err)
	}
	var shape struct{ AppKey backupKey }
	if err := json.Unmarshal(doc, &shape); err != nil {
		t.Fatal(err)
	}
	box, err := base64.StdEncoding.DecodeString(shape.AppKey.Age)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(box, []byte(" 16\n")) || !bytes.Contains(box, []byte("-> scrypt ")) {
		t.Errorf("the backup is not sealed at work factor 16:\n%q", box[:min(len(box), 120)])
	}
}

func TestABackupSealedAtWorkFactor18StillOpens(t *testing.T) {
	doc := `{"appKey": {"age": "` + sealedAt(t, keyA, "pw", 18) + `"}, "targets": {"age": "` +
		sealedAt(t, []byte(`{"nas":{"type":"sftp"}}`), "pw", 18) + `"}, "jobs": []}`
	rest, key, err := TakeBackupKey([]byte(doc), "pw")
	if err != nil || !bytes.Equal(key, keyA) {
		t.Fatalf("the key opened as %x, %v", key, err)
	}
	if _, targets, err := TakeBackupTargets(rest, "pw"); err != nil || targets == nil {
		t.Errorf("the targets opened as %s, %v", targets, err)
	}
}

// Opening costs what the file asks for, so a file may not ask for more than
// a phone can bear.
func TestABackupSealedAtWorkFactor19IsRefused(t *testing.T) {
	doc := `{"appKey": {"age": "` + sealedAt(t, keyA, "pw", 19) + `"}, "jobs": []}`
	if _, key, err := TakeBackupKey([]byte(doc), "pw"); err == nil {
		t.Errorf("the key opened: %x", key)
	}
	doc = `{"targets": {"age": "` + sealedAt(t, []byte(`{}`), "pw", 19) + `"}, "jobs": []}`
	if _, targets, err := TakeBackupTargets([]byte(doc), "pw"); err == nil {
		t.Errorf("the targets opened: %s", targets)
	}
}

func TestABackupCarriesTheTargetsLockedWithItsPassword(t *testing.T) {
	targets := []byte(`{"nas":{"type":"sftp","pass":"OBSCURED"}}`)
	doc, err := AddBackupTargets([]byte(`{"jobs":[]}`), targets, "hunter2")
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(doc, []byte("OBSCURED")) || bytes.Contains(doc, []byte("nas")) {
		t.Errorf("a backup with a password shows its targets:\n%s", doc)
	}
	if _, _, err := TakeBackupTargets(doc, ""); !errors.Is(err, ErrBackupLocked) {
		t.Errorf("without the password the targets answered %v", err)
	}
	if _, _, err := TakeBackupTargets(doc, "wrong"); !errors.Is(err, ErrBackupPassword) {
		t.Errorf("with another password the targets answered %v", err)
	}
	config, got, err := TakeBackupTargets(doc, "hunter2")
	if err != nil || !bytes.Equal(got, targets) {
		t.Fatalf("the targets came back as %s, %v", got, err)
	}
	if strings.Contains(string(config), "targets") {
		t.Errorf("the targets stayed in the configuration: %s", config)
	}
}

func TestABackupWithoutAPasswordCarriesTheTargetsAsRcloneKeepsThem(t *testing.T) {
	targets := []byte(`{"nas":{"type":"sftp","pass":"OBSCURED"}}`)
	doc, err := AddBackupTargets([]byte(`{"jobs":[]}`), targets, "")
	if err != nil {
		t.Fatal(err)
	}
	var shape struct {
		Targets struct {
			Plain json.RawMessage `json:"plain"`
		} `json:"targets"`
	}
	if err := json.Unmarshal(doc, &shape); err != nil || !bytes.Equal(shape.Targets.Plain, targets) {
		t.Fatalf("the backup reads %s", doc)
	}
	if _, got, err := TakeBackupTargets(doc, ""); err != nil || !bytes.Equal(got, targets) {
		t.Errorf("the targets came back as %s, %v", got, err)
	}
}

func TestABackupWithoutTargetsComesBackAsItWas(t *testing.T) {
	doc := []byte(`{"jobs":[]}`)
	config, targets, err := TakeBackupTargets(doc, "")
	if err != nil || targets != nil || !bytes.Equal(config, doc) {
		t.Errorf("got %s, %s, %v", config, targets, err)
	}
}
