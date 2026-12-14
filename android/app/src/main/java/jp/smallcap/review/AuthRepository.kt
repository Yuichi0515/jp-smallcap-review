package jp.smallcap.review

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.postgrest.Postgrest

/** ログインの窓口。Supabase の部分を差し替えられるようにしてある */
interface AuthRepository {
    /** 端末に保存したセッションがあれば true */
    suspend fun restoreSession(): Boolean

    suspend fun signIn(email: String, password: String): Result<Unit>

    suspend fun signOut()
}

/** Supabase の Auth を使う実装。セッションは supabase-kt が端末に保存する */
class SupabaseAuthRepository(private val client: SupabaseClient) : AuthRepository {
    override suspend fun restoreSession(): Boolean {
        client.auth.awaitInitialization()
        return client.auth.currentSessionOrNull() != null
    }

    override suspend fun signIn(email: String, password: String): Result<Unit> =
        runCatching {
            client.auth.signInWith(Email) {
                this.email = email
                this.password = password
            }
        }

    override suspend fun signOut() {
        runCatching { client.auth.signOut() }
    }
}

/** 設定が空なら null（クライアントを作らない） */
fun createSupabaseClientOrNull(url: String, key: String): SupabaseClient? {
    if (Config.validate(url, key) != null) return null
    return createSupabaseClient(url, key) {
        install(Auth)
        install(Postgrest)
    }
}
