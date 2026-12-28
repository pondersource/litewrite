// Apart from the other texts, because the Atomic version does not use these.
const lang = (navigator.language || navigator.browserLanguage).slice(0, 2)

const translations = {
  en: {
    changed: title => `“${title}” was also changed on another device. That version is shown now.`,
    deleted: title => `“${title}” was deleted on another device.`,
    back: title => `“${title}” was changed on another device while you deleted it, so it is back.`,
    useMine: 'Use my version',
    close: 'Close'
  },
  de: {
    changed: title => `„${title}“ wurde auch auf einem anderen Gerät geändert. Jetzt wird diese Version angezeigt.`,
    deleted: title => `„${title}“ wurde auf einem anderen Gerät gelöscht.`,
    back: title => `„${title}“ wurde auf einem anderen Gerät geändert, während du es gelöscht hast, und ist darum wieder da.`,
    useMine: 'Meine Version verwenden',
    close: 'Schließen'
  },
  fr: {
    changed: title => `« ${title} » a aussi été modifié sur un autre appareil. C’est cette version qui est affichée maintenant.`,
    deleted: title => `« ${title} » a été supprimé sur un autre appareil.`,
    back: title => `« ${title} » a été modifié sur un autre appareil pendant que vous le supprimiez, il est donc de retour.`,
    useMine: 'Utiliser ma version',
    close: 'Fermer'
  },
  ru: {
    changed: title => `Заметка «${title}» изменена и на другом устройстве. Сейчас показана та версия.`,
    deleted: title => `Заметка «${title}» удалена на другом устройстве.`,
    back: title => `Заметка «${title}» изменена на другом устройстве, пока вы её удаляли, поэтому она вернулась.`,
    useMine: 'Вернуть мою версию',
    close: 'Закрыть'
  }
}

module.exports = translations[lang] || translations.en
