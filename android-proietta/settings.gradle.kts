// Mirror ufficiale di Google per Maven Central: se Maven Central risponde «429 Too Many Requests»
// (succede sui server condivisi di GitHub), Gradle scarica da qui.
val centralMirror = "https://maven-central.storage-download.googleapis.com/maven2/"
pluginManagement { repositories { google(); maven(url = "https://maven-central.storage-download.googleapis.com/maven2/"); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); maven(url = centralMirror); mavenCentral() } }
rootProject.name = "5AHubProietta"
include(":app")
