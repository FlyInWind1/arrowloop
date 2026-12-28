package arrowloop.halleluja.design

import android.app.AuthenticationRequiredException
import android.app.PendingIntent
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.LocalServerSocket
import android.net.LocalSocket
import android.net.Uri
import android.os.Process
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/**
 * Folders other apps share through Android's file picker, such as the files a
 * keyboard keeps in its own storage. Only this app can open them, through the
 * Storage Access Framework, so it answers for them on a socket the engine
 * puts behind the Apps target (see internal/appdocs for the protocol). The
 * socket takes connections from this app's own processes alone.
 *
 * SAF cannot set a modification time, and the sync compares size and time.
 * The time the engine asks for is kept here and reported for as long as the
 * file's own size and time are still the ones it had then, and so are the
 * bytes written into a file its provider has not taken yet (see [Kept]).
 */
object Docs {

    /** A shared folder: its name in the target, the grant, and the app that shares it. */
    class Folder(val name: String, val uri: Uri, val app: String)

    private const val TAG = "ArrowLoop"
    private const val TIMES = "docTimes"
    private const val NAMES = "docNames"
    private const val CHUNK = 64 * 1024

    private val COLUMNS = arrayOf(
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_FLAGS,
    )

    @Volatile
    private var server: LocalServerSocket? = null

    /** The folders granted so far, in the order they were added, named apart. */
    @Synchronized
    fun folders(context: Context): List<Folder> {
        val grants = context.contentResolver.persistedUriPermissions
            .filter { it.isReadPermission && DocumentsContract.isTreeUri(it.uri) }
            .sortedBy { it.persistedTime }
            .map { it.uri }
        val names = context.getSharedPreferences(NAMES, Context.MODE_PRIVATE)
        val kept = names.all.mapNotNull { (uri, name) -> (name as? String)?.let { uri to it } }.toMap()
        val given = folderNames(
            grants.map { it.toString() },
            kept,
            treeId = { folderName(DocumentsContract.getTreeDocumentId(Uri.parse(it))) },
        ) { displayName(context, Uri.parse(it))?.let(::folderName) }
        if (given.keep.isNotEmpty()) {
            names.edit().apply { given.keep.forEach { (uri, name) -> putString(uri, name) } }.apply()
        }
        return grants.map { Folder(given.names.getValue(it.toString()), it, appLabel(context, it)) }
    }

    /** The folder's name from its app, or null while the app does not answer, as while its SD card is out. */
    private fun displayName(context: Context, tree: Uri): String? {
        val root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        return try {
            context.contentResolver.query(root, arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }
        } catch (e: Exception) {
            null
        }
    }

    private fun appLabel(context: Context, tree: Uri): String {
        val pm = context.packageManager
        val provider = tree.authority?.let { pm.resolveContentProvider(it, 0) } ?: return tree.authority ?: ""
        return provider.applicationInfo.loadLabel(pm).toString()
    }

    /** Keeps the folder the file picker returned, for reading and, where allowed, writing. */
    fun add(context: Context, result: Intent) {
        val uri = result.data ?: return
        val flags = result.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        context.contentResolver.takePersistableUriPermission(uri, flags)
        Engine.restart(context)
    }

    /** Gives the grant back. Its name stays taken, so no other folder inherits the jobs that used it. */
    fun remove(context: Context, uri: Uri) {
        val all = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        try {
            context.contentResolver.releasePersistableUriPermission(uri, all)
        } catch (e: SecurityException) {
            // Already gone, which is what was asked for.
        }
        Engine.restart(context)
    }

    /** The variable that makes the engine offer the Apps target; empty without folders. */
    @Synchronized
    fun environment(context: Context): Map<String, String> {
        if (folders(context).isEmpty()) return emptyMap()
        val name = "${context.packageName}.docs"
        if (server == null) {
            server = try {
                listen(context.applicationContext, name)
            } catch (e: IOException) {
                Log.w(TAG, "shared folders: cannot listen on $name: ${e.message}")
                return emptyMap()
            }
        }
        // Go reads a leading @ as Linux's abstract namespace, where Android's
        // local sockets live.
        return mapOf("ARROWLOOP_DOCS_SOCKET" to "@$name")
    }

    private fun listen(context: Context, name: String): LocalServerSocket {
        val socket = LocalServerSocket(name)
        Thread {
            while (true) {
                val conn = try {
                    socket.accept()
                } catch (e: IOException) {
                    Log.w(TAG, "shared folders: ${e.message}")
                    break
                }
                Thread {
                    exchange(conn) { answer(context, conn) }?.let {
                        Log.w(TAG, "shared folders: a request broke off: ${it.javaClass.simpleName} ${it.message}")
                    }
                }.apply { isDaemon = true }.start()
            }
        }.apply { isDaemon = true }.start()
        return socket
    }

    /** A request that cannot be done, with the code internal/appdocs reads. */
    private class Refusal(val code: String?, message: String) : Exception(message)

    private fun missing(what: String) = Refusal("missing", "$what is not there")

    private fun denied(what: String) = Refusal("denied", what)

    private fun answer(context: Context, conn: LocalSocket) {
        // Every app on the phone can reach the abstract namespace.
        if (conn.peerCredentials.uid != Process.myUid()) return
        val input = DataInputStream(BufferedInputStream(conn.inputStream))
        val output = BufferedOutputStream(conn.outputStream)
        val request = JSONObject(readLine(input))
        val op = request.getString("op")
        val reply = JSONObject()
        var body: InputStream? = null
        try {
            val session = Session(context, folders(context))
            when (op) {
                "stat" -> reply.put("entry", session.stat(request.getString("path")))
                "list" -> reply.put("entries", session.list(request.getString("path")))
                "read" -> body = session.read(request.getString("path"))
                "write" -> session.write(request.getString("path"), input)
                "touch" -> session.touch(request.getString("path"), request.getLong("mtime"))
                "mkdir" -> session.mkdir(request.getString("path"))
                "remove" -> session.remove(request.getString("path"), dir = false)
                "rmdir" -> session.remove(request.getString("path"), dir = true)
                "rename" -> session.rename(
                    request.getString("path"), request.getString("to"), request.optBoolean("replace"),
                )
                else -> throw Refusal(null, "unknown request $op")
            }
        } catch (e: Refusal) {
            e.code?.let { reply.put("code", it) }
            reply.put("error", e.message)
        } catch (e: Exception) {
            // Providers throw what they like, IllegalArgumentException and
            // UnsupportedOperationException among them.
            val code = refusal(e)
            if (code == null) reply.put("error", "${e.javaClass.simpleName}: ${e.message}")
            else reply.put("code", code).put("error", e.message ?: code)
        }
        val folder = request.optString("path").split('/').firstOrNull { it.isNotEmpty() }
        if (folder != null) {
            if (reply.optString("code") == "locked") Unlock.locked(context, folder) else Unlock.open(context, folder)
        }
        // The engine sends a whole file before it reads the answer, so a
        // refused write still has to take it in.
        if (op == "write" && reply.has("error")) {
            try {
                readChunks(input, nowhere)
            } catch (_: IOException) {
            }
        }
        output.write((reply.toString() + "\n").toByteArray())
        body?.use { writeChunks(it, DataOutputStream(output)) }
        output.flush()
    }

    private val nowhere = object : OutputStream() {
        override fun write(b: Int) {}
        override fun write(b: ByteArray, off: Int, len: Int) {}
    }

    private fun readLine(input: InputStream): String {
        val line = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b == -1 || b == '\n'.code) break
            line.write(b)
        }
        return line.toString(Charsets.UTF_8.name())
    }

    private fun writeChunks(from: InputStream, to: DataOutputStream) {
        val buf = ByteArray(CHUNK)
        while (true) {
            val n = from.read(buf)
            if (n == -1) break
            if (n == 0) continue
            to.writeInt(n)
            to.write(buf, 0, n)
        }
        to.writeInt(0)
    }

    private fun readChunks(from: DataInputStream, to: OutputStream): Long {
        val buf = ByteArray(CHUNK)
        var total = 0L
        while (true) {
            val n = from.readInt()
            if (n == 0) return total
            if (n < 0 || n > CHUNK) throw IOException("a chunk of $n bytes")
            from.readFully(buf, 0, n)
            to.write(buf, 0, n)
            total += n
        }
    }

    /** One document: where it is and what its provider says about it. */
    private class Doc(
        val tree: Uri,
        val id: String,
        val name: String,
        val dir: Boolean,
        val size: Long,
        val modified: Long,
        val flags: Int,
    ) {
        val uri: Uri get() = DocumentsContract.buildDocumentUriUsingTree(tree, id)
    }

    /** Answers one request against the folders as they are now. */
    private class Session(val context: Context, val folders: List<Folder>) {
        private val resolver: ContentResolver = context.contentResolver
        private val times = context.getSharedPreferences(TIMES, Context.MODE_PRIVATE)

        private fun parts(path: String) = path.split('/').filter { it.isNotEmpty() }

        private fun row(tree: Uri, c: Cursor) = Doc(
            tree,
            id = c.getString(0),
            name = c.getString(1) ?: c.getString(0),
            dir = c.getString(2) == Document.MIME_TYPE_DIR,
            size = if (c.isNull(3)) 0 else c.getLong(3),
            modified = if (c.isNull(4)) 0 else c.getLong(4),
            flags = if (c.isNull(5)) 0 else c.getInt(5),
        )

        private fun query(tree: Uri, id: String): Doc =
            resolver.query(DocumentsContract.buildDocumentUriUsingTree(tree, id), COLUMNS, null, null, null)
                ?.use { if (it.moveToFirst()) row(tree, it) else null }
                ?: throw missing(id)

        private fun children(dir: Doc): List<Doc> {
            val uri = DocumentsContract.buildChildDocumentsUriUsingTree(dir.tree, dir.id)
            val found = ArrayList<Doc>()
            resolver.query(uri, COLUMNS, null, null, null)?.use { c ->
                while (c.moveToNext()) found.add(row(dir.tree, c))
            }
            return found
        }

        private fun child(dir: Doc, name: String): Doc? = children(dir).firstOrNull { it.name == name }

        /** The document at path, or null for the top level that lists the folders. */
        fun find(path: String): Doc? {
            val parts = parts(path)
            if (parts.isEmpty()) return null
            val folder = folders.firstOrNull { it.name == parts[0] } ?: throw missing(path)
            var doc = query(folder.uri, DocumentsContract.getTreeDocumentId(folder.uri))
            for (part in parts.drop(1)) {
                if (!doc.dir) throw missing(path)
                doc = child(doc, part) ?: throw missing(path)
            }
            return doc
        }

        /** The folder that holds path and the name path ends in. */
        private fun parent(path: String): Pair<Doc, String> {
            val parts = parts(path)
            if (parts.size < 2) throw denied("only Android adds and removes the shared folders themselves")
            val dir = find(parts.dropLast(1).joinToString("/")) ?: throw missing(path)
            if (!dir.dir) throw missing(path)
            return dir to parts.last()
        }

        private fun key(doc: Doc) = "${doc.tree}|${doc.id}"

        private fun keep(doc: Doc, kept: Kept?) {
            val key = key(doc)
            val text = kept?.encode()
            if (times.getString(key, null) == text) return
            if (text == null) times.edit().remove(key).apply() else times.edit().putString(key, text).apply()
        }

        /** The size and time to report, which the provider may not know yet, see [shown]. */
        private fun reported(doc: Doc): Shown {
            val shown = shown(Kept.decode(times.getString(key(doc), null)), doc.modified, doc.size)
            keep(doc, shown.kept)
            return shown
        }

        private fun json(name: String, doc: Doc?): JSONObject {
            val out = JSONObject().put("name", name).put("dir", doc?.dir ?: true)
            if (doc == null) return out.put("size", 0).put("mtime", 0)
            if (doc.dir) return out.put("size", 0).put("mtime", doc.modified)
            val shown = reported(doc)
            return out.put("size", shown.size).put("mtime", shown.mtime)
        }

        fun stat(path: String): JSONObject {
            val doc = find(path) ?: return json("/", null)
            // A shared folder goes by its name in the target, which can carry a number.
            return json(parts(path).last(), doc)
        }

        fun list(path: String): JSONArray {
            val doc = find(path)
            val out = JSONArray()
            if (doc == null) {
                for (folder in folders) {
                    val root = try {
                        query(folder.uri, DocumentsContract.getTreeDocumentId(folder.uri))
                    } catch (e: Exception) {
                        // The app was uninstalled, or took its folder back.
                        continue
                    }
                    out.put(json(folder.name, root))
                }
                return out
            }
            if (!doc.dir) throw missing(path)
            for (child in children(doc)) {
                // Leaving it out would read as a deletion.
                if (!isFileName(child.name)) {
                    throw denied("the app calls a file in $path \"${child.name}\", which is no file name. Rename it there")
                }
                out.put(json(child.name, child))
            }
            return out
        }

        fun read(path: String): InputStream {
            val doc = find(path) ?: throw denied("the top level is not a file")
            if (doc.dir) throw denied("$path is a folder")
            return resolver.openInputStream(doc.uri) ?: throw missing(path)
        }

        fun write(path: String, body: DataInputStream) {
            val (dir, name) = parent(path)
            val existing = child(dir, name)
            if (existing != null && existing.dir) throw denied("$path is a folder")
            val uri = existing?.uri ?: create(dir, name, "application/octet-stream")
            val written = try {
                open(uri).use { readChunks(body, it) }
            } catch (e: Exception) {
                // A new file left half written would pass for the real one.
                if (existing == null) DocumentsContract.deleteDocument(resolver, uri)
                throw e
            }
            val doc = query(dir.tree, DocumentsContract.getDocumentId(uri))
            keep(doc, if (doc.size == written) null else Kept.written(written, doc.modified, doc.size))
        }

        /** Truncating where the provider knows how; plain "w" does not on every one. */
        private fun open(uri: Uri): OutputStream = try {
            resolver.openOutputStream(uri, "wt")
        } catch (e: IllegalArgumentException) {
            resolver.openOutputStream(uri, "w")
        } catch (e: FileNotFoundException) {
            resolver.openOutputStream(uri, "w")
        } ?: throw denied("cannot write $uri")

        /** Makes a document and checks the provider kept its name. */
        private fun create(dir: Doc, name: String, mime: String): Uri {
            val uri = DocumentsContract.createDocument(resolver, dir.uri, mime, name)
                ?: throw denied("${dir.name} takes no new files")
            val made = query(dir.tree, DocumentsContract.getDocumentId(uri))
            if (made.name != name) {
                DocumentsContract.deleteDocument(resolver, uri)
                throw denied("the app would name $name ${made.name}")
            }
            return uri
        }

        fun touch(path: String, mtime: Long) {
            val doc = find(path) ?: return
            if (doc.dir) return
            val waiting = reported(doc).kept?.takeIf { it.written != null }
            keep(doc, waiting?.dated(mtime) ?: Kept.dated(mtime, doc.modified, doc.size))
        }

        fun mkdir(path: String) {
            val (dir, name) = parent(path)
            if (child(dir, name) != null) throw Refusal(null, "$path already exists")
            create(dir, name, Document.MIME_TYPE_DIR)
        }

        fun remove(path: String, dir: Boolean) {
            parent(path)
            val doc = find(path) ?: throw missing(path)
            if (doc.dir != dir) throw denied(if (dir) "$path is a file" else "$path is a folder")
            if (dir && children(doc).isNotEmpty()) throw Refusal(null, "$path is not empty")
            if (!DocumentsContract.deleteDocument(resolver, doc.uri)) throw denied("cannot remove $path")
            times.edit().remove(key(doc)).apply()
        }

        fun rename(path: String, to: String, replace: Boolean) {
            val (fromDir, _) = parent(path)
            val doc = find(path) ?: throw missing(path)
            val (toDir, name) = parent(to)
            if (toDir.tree != fromDir.tree) throw denied("$path and $to are in different shared folders")
            child(toDir, name)?.let { there ->
                if (!replace || there.dir) throw Refusal(null, "$to already exists")
                DocumentsContract.deleteDocument(resolver, there.uri)
            }
            val kept = times.getString(key(doc), null)
            var uri = doc.uri
            if (toDir.id != fromDir.id) {
                uri = if (doc.flags and Document.FLAG_SUPPORTS_MOVE != 0) {
                    DocumentsContract.moveDocument(resolver, uri, fromDir.uri, toDir.uri)
                } else {
                    copy(doc, toDir)
                } ?: throw denied("cannot move $path")
            }
            val now = query(doc.tree, DocumentsContract.getDocumentId(uri))
            if (now.name != name) {
                uri = DocumentsContract.renameDocument(resolver, uri, name) ?: uri
            }
            times.edit().remove(key(doc)).apply()
            if (kept != null) {
                val moved = query(doc.tree, DocumentsContract.getDocumentId(uri))
                times.edit().putString(key(moved), kept).apply()
            }
        }

        /** Moves a file by copying it, for providers that cannot move. */
        private fun copy(doc: Doc, toDir: Doc): Uri {
            if (doc.dir) throw denied("the app cannot move folders")
            val uri = create(toDir, doc.name, "application/octet-stream")
            resolver.openInputStream(doc.uri)!!.use { from -> open(uri).use { from.copyTo(it) } }
            DocumentsContract.deleteDocument(resolver, doc.uri)
            return uri
        }
    }

    /**
     * What unlocks the shared folder of that name while its app keeps it
     * locked, or null while it is open. A folder that fails another way is not
     * locked, and the run that tries it says why.
     */
    fun unlockWay(context: Context, folder: String): PendingIntent? {
        val tree = folders(context).firstOrNull { it.name == folder }?.uri ?: return null
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        return try {
            // Cryptomator answers for a vault's top even while it is locked,
            // and refuses to list what is in it.
            context.contentResolver.query(children, arrayOf(Document.COLUMN_DOCUMENT_ID), null, null, null)?.close()
            null
        } catch (e: AuthenticationRequiredException) {
            e.userAction
        } catch (e: Exception) {
            Log.w(TAG, "shared folders: $folder: ${e.javaClass.simpleName} ${e.message}")
            null
        }
    }

    /** The system's folder picker. */
    fun pickIntent(): Intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION or
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
    )

    /**
     * The folder pickers to try in turn, Android's own first. Some phones, such
     * as OPPO's with ColorOS, answer the plain request with their own file
     * manager, which offers none of the folders other apps share.
     */
    fun pickIntents(): List<Intent> = SYSTEM_PICKERS.map { pickIntent().setPackage(it) } + pickIntent()

    private val SYSTEM_PICKERS = listOf("com.google.android.documentsui", "com.android.documentsui")

    /** Whether some app on the phone answers the folder picker. */
    fun canPick(context: Context): Boolean =
        context.packageManager.queryIntentActivities(pickIntent(), PackageManager.MATCH_DEFAULT_ONLY).isNotEmpty()
}

/**
 * The code internal/appdocs reads for what a provider threw, or null for one
 * it has none for. A provider asking for its user, as Cryptomator does for a
 * locked vault, throws a kind of SecurityException, so it is told apart first.
 */
internal fun refusal(e: Exception): String? = when (e) {
    is AuthenticationRequiredException -> "locked"
    is SecurityException -> "denied"
    is FileNotFoundException -> "missing"
    else -> null
}

/** The names the granted folders go by, by tree URI, and the new ones among them to keep from now on. */
internal class FolderNames(val names: Map<String, String>, val keep: Map<String, String>)

/**
 * Names the granted folders, given in the order they were added. A folder
 * keeps the name it was first given, kept says which, and no other folder
 * ever takes it: jobs find their folder by that name, and a name passed on
 * would point them at another app's files. A new folder goes by the name its
 * app gives it, numbered when that is taken. One whose app does not answer
 * goes by treeId until it does, and so do the new folders after it, whose
 * numbers its name may still change.
 */
internal fun folderNames(
    grants: List<String>,
    kept: Map<String, String>,
    treeId: (String) -> String,
    named: (String) -> String?,
): FolderNames {
    val taken = HashSet(kept.values)
    val keep = HashMap<String, String>()
    var sure = true
    val names = grants.associateWith { uri ->
        kept[uri] ?: run {
            val given = named(uri)
            if (given == null) sure = false
            val first = given ?: treeId(uri)
            var name = first
            var n = 2
            while (!taken.add(name)) name = "$first ${n++}"
            if (sure) keep[uri] = name
            name
        }
    }
    return FolderNames(names, keep)
}

/**
 * Runs one request on conn and closes it, returning what broke it off. The
 * engine hangs up mid-file whenever it is stopped or its spool fails, and an
 * exception left to a connection's thread would end the whole app.
 */
internal fun exchange(conn: Closeable, work: () -> Unit): Exception? = try {
    conn.use { work() }
    null
} catch (e: Exception) {
    e
}

/** A shared folder's name in the target, made from the one its app gives it. */
internal fun folderName(name: String) =
    name.replace('/', '_').replace('\u0000', '_').ifBlank { "folder" }.takeIf(::isFileName) ?: "folder"

/** Whether name names one entry of its folder. The engine puts it into a path, where ".." leads out of the folder. */
internal fun isFileName(name: String) =
    name.isNotEmpty() && name != "." && name != ".." && name.none { it == '/' || it == '\u0000' }
