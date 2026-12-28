package vpnconn

import (
	"strings"
	"testing"

	_ "github.com/rclone/rclone/backend/azureblob"
	_ "github.com/rclone/rclone/backend/drive"
	_ "github.com/rclone/rclone/backend/filescom"
	_ "github.com/rclone/rclone/backend/googlecloudstorage"
	_ "github.com/rclone/rclone/backend/iclouddrive"
	_ "github.com/rclone/rclone/backend/mega"
	_ "github.com/rclone/rclone/backend/oracleobjectstorage"
	_ "github.com/rclone/rclone/backend/premiumizeme"
	_ "github.com/rclone/rclone/backend/s3"
	_ "github.com/rclone/rclone/backend/sftp"
	_ "github.com/rclone/rclone/backend/shade"
	_ "github.com/rclone/rclone/backend/smb"
)

func TestWhichSidesCanGoThroughTheVPN(t *testing.T) {
	for _, c := range []struct {
		remote  string
		refused string
	}{
		{remote: ":smb,host=192.168.178.1,user=someone:share"},
		{remote: ":smb,host=nas.local,port=4450:share/backup"},
		{remote: ":smb,host=dc.example.com,use_kerberos=true:share", refused: "Kerberos"},
		{remote: ":azureblob,account=someone:box", refused: "azureblob"},
		{remote: ":sftp,host=192.0.2.10,ssh='ssh nas':", refused: "ssh command"},
		{remote: ":mega,user=someone:", refused: "mega"},
		{remote: ":drive,scope=drive:"},
		{remote: ":drive,env_auth=true:", refused: "signs in"},
		{remote: ":drive,env_auth=true,service_account_file='/keys/sa.json':"},
		{remote: ":google cloud storage,env_auth=true:box", refused: "google cloud storage"},
		{remote: ":shade,drive_id=1:", refused: "shade"},
		{remote: ":iclouddrive,apple_id=someone:", refused: "iclouddrive"},
		{remote: ":filescom,site=someone:", refused: "filescom"},
		{remote: ":premiumizeme:", refused: "premiumizeme"},
		{remote: ":s3,provider=AWS,access_key_id=K,secret_access_key=S:box"},
		{remote: ":s3,provider=AWS,env_auth=true,access_key_id=K,secret_access_key=S:box"},
		{remote: ":s3,provider=AWS,env_auth=true:box", refused: "env_auth"},
		{remote: ":s3,provider=AWS,access_key_id=K,secret_access_key=S,role_arn='arn:aws:iam::1:role/x':box", refused: "role_arn"},
		{remote: ":s3,provider=IDrive,access_key_id=K,secret_access_key=S:box", refused: "IDrive"},
		{remote: ":s3,provider=IBMCOS,v2_auth=true,ibm_api_key=K,ibm_resource_instance_id=I:box", refused: "IBM"},
		{remote: ":s3,provider=IBMCOS,access_key_id=K,secret_access_key=S:box"},
		{remote: ":oracleobjectstorage,provider=user_principal_auth,namespace=n:box"},
		{remote: ":oracleobjectstorage,provider=instance_principal_auth,namespace=n:box", refused: "instance_principal_auth"},
	} {
		err := Unroutable(c.remote)
		switch {
		case c.refused == "" && err != nil:
			t.Errorf("%s was refused: %v", c.remote, err)
		case c.refused != "" && (err == nil || !strings.Contains(err.Error(), c.refused)):
			t.Errorf("%s: %v, want a refusal that names %s", c.remote, err, c.refused)
		}
	}
}
