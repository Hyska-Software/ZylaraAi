//! Askama templates for the minimal browser pages required by account login
//! (Google/e-mail), OAuth consent and Checkout return.

use askama::Template;

#[derive(Template)]
#[template(path = "web/templates/login.html")]
pub struct LoginTemplate {
    pub email: String,
    pub notice: String,
    pub error: String,
    pub return_to: String,
    pub csrf: String,
    pub google_enabled: bool,
    pub google_start_url: String,
    pub signup_url: String,
    pub forgot_url: String,
}

#[derive(Template)]
#[template(path = "web/templates/signup.html")]
pub struct SignupTemplate {
    pub name: String,
    pub email: String,
    pub error: String,
    pub return_to: String,
    pub csrf: String,
    pub google_enabled: bool,
    pub google_start_url: String,
    pub login_url: String,
}

#[derive(Template)]
#[template(path = "web/templates/consent.html")]
pub struct ConsentTemplate {
    pub client_id: String,
    pub redirect_uri: String,
    pub response_type: String,
    pub scope: String,
    pub state: String,
    pub code_challenge: String,
    pub code_challenge_method: String,
    pub csrf: String,
    pub account: String,
    pub scopes: Vec<String>,
}

#[derive(Template)]
#[template(path = "web/templates/message.html")]
pub struct MessageTemplate {
    pub title: String,
    pub message: String,
    pub has_link: bool,
    pub link_href: String,
    pub link_label: String,
}

impl MessageTemplate {
    pub fn new(title: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            message: message.into(),
            has_link: false,
            link_href: String::new(),
            link_label: String::new(),
        }
    }

    pub fn with_link(
        mut self,
        href: impl Into<String>,
        label: impl Into<String>,
    ) -> Self {
        self.has_link = true;
        self.link_href = href.into();
        self.link_label = label.into();
        self
    }
}

#[derive(Template)]
#[template(path = "web/templates/forgot.html")]
pub struct ForgotTemplate {
    pub error: String,
    pub csrf: String,
}

#[derive(Template)]
#[template(path = "web/templates/reset.html")]
pub struct ResetTemplate {
    pub token: String,
    pub error: String,
    pub csrf: String,
}

#[derive(Template)]
#[template(path = "web/templates/confirm_email.html")]
pub struct ConfirmEmailTemplate {
    pub token: String,
    pub error: String,
    pub csrf: String,
}

#[derive(Template)]
#[template(path = "web/templates/billing_result.html")]
pub struct BillingResultTemplate {
    pub success: bool,
    pub title: String,
    pub message: String,
}
