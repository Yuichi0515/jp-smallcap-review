package jp.smallcap.review

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import jp.smallcap.review.ui.AppColors

@Composable
fun LoginScreen(
    state: AuthUiState,
    configError: String?,
    onSignIn: (String, String) -> Unit,
) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
    ) {
        Text("小型株の観察と検証", color = AppColors.accent, style = MaterialTheme.typography.titleLarge)
        Text("ログイン", style = MaterialTheme.typography.headlineMedium)
        if (configError != null) {
            Text(configError, color = MaterialTheme.colorScheme.error)
        }
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("メール") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("パスワード") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth(),
        )
        state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Button(
            onClick = { onSignIn(email, password) },
            enabled = !state.busy && configError == null,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(if (state.busy) "ログインしています…" else "ログイン")
        }
    }
}
